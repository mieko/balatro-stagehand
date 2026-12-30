local json = require('dkjson')
local utf8 = require('utf8')
local Transport = require('balatro_stagehand.transport')
local Bridge = {}
Bridge.__index = Bridge
Bridge.PARSE_ERROR = -32700
Bridge.INVALID_REQUEST = -32600
Bridge.METHOD_NOT_FOUND = -32601
Bridge.INVALID_PARAMS = -32602
Bridge.INTERNAL_ERROR = -32603
Bridge.AUTHENTICATION_FAILED = -32001
Bridge.UNSUPPORTED_PROTOCOL = -32002
Bridge.UNKNOWN_HANDLE = -32004
Bridge.RESOURCE_LIMIT = -32010
Bridge.IMAGE_UNAVAILABLE = -32020
Bridge.INPUT_CONFLICT = -32030

function Bridge.fail(code, message, data)
    error({ code = code, message = message, data = data }, 0)
end

function Bridge.array(values)
    return setmetatable(values or {}, { __jsontype = 'array' })
end

function Bridge.new(options)
    local token = options.token
    assert(
        token == nil or (type(token) == 'string' and token ~= ''),
        'token must be a nonempty string or nil'
    )
    local host = options.host or 'localhost'
    local self = setmetatable({
        token = token,
        instance = assert(options.instance),
        roots = {},
        tick = 0,
    }, Bridge)
    self.transport = Transport.new(host, options.port or 0, function(peer, bytes)
        self:message(peer, bytes)
    end, function(peer)
        if self.on_close then
            self.on_close(peer)
        end
    end, token ~= nil, options.assets)

    return self
end

function Bridge:register(label, contract, operations, observer, events, operation_info)
    local id = self.instance .. ':' .. label
    self.roots[id] = {
        id = id,
        label = label,
        contract = contract,
        operations = operations,
        observer = observer,
        events = events or {},
        operation_info = operation_info or setmetatable({}, { __jsontype = 'object' }),
        version = '2',
    }

    return id
end

function Bridge:describe(root)
    local operations = Bridge.array()

    for name in pairs(root.operations) do
        operations[#operations + 1] = name
    end

    table.sort(operations)
    local events = Bridge.array()

    for name in pairs(root.events) do
        events[#events + 1] = name
    end

    table.sort(events)

    return {
        id = root.id,
        label = root.label,
        contract = root.contract,
        version = root.version,
        operations = operations,
        events = events,
        conditions = Bridge.array(),
        operationInfo = root.operation_info,
    }
end

function Bridge:list()
    local roots = Bridge.array()

    for _, root in pairs(self.roots) do
        roots[#roots + 1] = self:describe(root)
    end

    table.sort(roots, function(a, b)
        return a.label < b.label
    end)

    return roots
end

function Bridge:clock()
    return { processFrame = self.tick, monotonicMs = love.timer.getTime() * 1000 }
end

function Bridge:dispatch(peer, method, params)
    if method == 'session.hello' then
        if self.token and params.token ~= self.token then
            Bridge.fail(Bridge.AUTHENTICATION_FAILED, 'Authentication failed')
        end

        if params.protocol ~= 2 then
            Bridge.fail(Bridge.UNSUPPORTED_PROTOCOL, 'Unsupported protocol')
        end

        peer.authenticated = true
        local major, minor, patch = love.getVersion()

        return {
            protocol = 2,
            instance = self.instance,
            clock = self:clock(),
            services = self:list(),
            features = Bridge.array(),
            engine = { name = 'LÖVE', major = major, minor = minor, patch = patch },
        }
    end

    if not peer.authenticated then
        Bridge.fail(Bridge.AUTHENTICATION_FAILED, 'Authenticate with session.hello first')
    end

    if method == 'services.list' then
        return self:list()
    end

    if method == 'events.unsubscribe' then
        local existed = peer.subscriptions[params.subscription] ~= nil
        peer.subscriptions[params.subscription] = nil

        return existed
    end

    local root = self.roots[params.id]

    if not root then
        Bridge.fail(Bridge.UNKNOWN_HANDLE, 'Unknown object')
    end

    if method == 'service.describe' then
        return self:describe(root)
    end

    if method == 'service.observe' then
        return {
            id = root.id,
            value = root.observer and root.observer() or json.null,
            clock = self:clock(),
        }
    end

    if method == 'service.invoke' then
        local operation = root.operations[params.operation]

        if not operation then
            Bridge.fail(Bridge.METHOD_NOT_FOUND, 'Unknown registered operation')
        end

        if type(params.params or {}) ~= 'table' then
            Bridge.fail(Bridge.INVALID_PARAMS, 'Expected parameters object')
        end

        return operation(params.params or {}, peer)
    end

    if method == 'events.subscribe' then
        if not root.events[params.event] then
            Bridge.fail(Bridge.INVALID_PARAMS, 'Unknown event')
        end

        local count = 0

        for _ in pairs(peer.subscriptions) do
            count = count + 1
        end

        if count >= 128 then
            Bridge.fail(Bridge.RESOURCE_LIMIT, 'Subscription limit reached')
        end

        local id = params.subscription
        if type(id) ~= 'string' or #id == 0 or #id > 64 or peer.subscriptions[id] then
            Bridge.fail(Bridge.INVALID_PARAMS, 'Expected a unique subscription ID (1-64 bytes)')
        end

        peer.subscriptions[id] = { object = root.id, event = params.event }

        return true
    end

    Bridge.fail(Bridge.METHOD_NOT_FOUND, 'Unknown method')
end

function Bridge:response(peer, request)
    if
        type(request) ~= 'table'
        or request.jsonrpc ~= '2.0'
        or type(request.method) ~= 'string'
        or (request.params ~= nil and type(request.params) ~= 'table')
    then
        return {
            jsonrpc = '2.0',
            id = json.null,
            error = { code = Bridge.INVALID_REQUEST, message = 'Invalid request' },
        }
    end

    local ok, result = pcall(self.dispatch, self, peer, request.method, request.params or {})

    if request.id == nil then
        return
    end

    local response = { jsonrpc = '2.0', id = request.id }

    if ok then
        response.result = result == nil and json.null or result
    else
        response.error = type(result) == 'table' and result
            or { code = Bridge.INTERNAL_ERROR, message = tostring(result) }
    end

    return response, ok and request.method == 'service.invoke'
end

function Bridge:message(peer, bytes)
    local request, position, problem = json.decode(bytes, 1, json.null)

    if problem or bytes:sub(position):match('%S') then
        self.transport:send(
            peer,
            json.encode({
                jsonrpc = '2.0',
                id = json.null,
                error = { code = Bridge.PARSE_ERROR, message = 'Invalid JSON' },
            })
        )
        return
    end

    local metadata = type(request) == 'table' and getmetatable(request)
    local result, invoked

    if metadata and metadata.__jsontype == 'array' then
        if #request == 0 or #request > 64 then
            result = {
                jsonrpc = '2.0',
                id = json.null,
                error = {
                    code = Bridge.INVALID_REQUEST,
                    message = 'Expected 1–64 batch requests',
                },
            }
        else
            result = Bridge.array()
            invoked = {}

            for _, item in ipairs(request) do
                local response, ran = self:response(peer, item)

                if response then
                    result[#result + 1] = response
                    invoked[#result] = ran
                end
            end

            if #result == 0 then
                return
            end
        end
    else
        result, invoked = self:response(peer, request)
    end

    if result then
        self.transport:send(peer, self:encode_response(result, invoked))
    end
end

function Bridge:encode_response(response, invoked)
    local ok, encoded = pcall(json.encode, response)

    local message

    if not ok then
        message = 'RPC result cannot be encoded'
    elseif #encoded > Transport.MAX_BYTES then
        message = 'RPC result exceeds the message limit'
    elseif not utf8.len(encoded) then
        message = 'RPC result is not valid UTF-8'
    else
        return encoded
    end

    -- Losing a batch reply must not make a completed call look like a refusal.
    local function failure(item, submitted)
        if item.error and type(item.error.data) == 'table' then
            submitted = item.error.data.submitted
        end

        return {
            jsonrpc = '2.0',
            id = item.id,
            error = {
                code = item.error and item.error.code or Bridge.RESOURCE_LIMIT,
                message = submitted and (message .. '; do not replay automatically') or message,
                data = submitted and { submitted = true } or nil,
            },
        }
    end

    if response.jsonrpc then
        return json.encode(failure(response, invoked))
    end

    local failures = Bridge.array()

    for i, item in ipairs(response) do
        failures[i] = failure(item, invoked[i])
    end

    return json.encode(failures)
end

function Bridge:emit(object, event, value)
    for peer in pairs(self.transport.peers) do
        for id, subscription in pairs(peer.subscriptions) do
            if subscription.object == object and subscription.event == event then
                self.transport:send(
                    peer,
                    json.encode({
                        jsonrpc = '2.0',
                        method = 'events.published',
                        params = {
                            subscription = id,
                            id = object,
                            event = event,
                            value = value,
                            clock = self:clock(),
                        },
                    })
                )
            end
        end
    end
end

function Bridge:update()
    self.tick = self.tick + 1
    self.transport:update()
end

return Bridge
