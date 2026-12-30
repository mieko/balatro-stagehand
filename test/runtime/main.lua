for _, name in ipairs({
    'bridge',
    'game_service',
    'transport',
    'http',
    'errors',
    'love_script',
    'love_runtime',
    'server_config',
    'access_token',
}) do
    package.preload['balatro_stagehand.' .. name] =
        assert(love.filesystem.load('mod/' .. name .. '.lua'))
end

for _, name in ipairs({ 'frame', 'handshake', 'tools', 'bit' }) do
    package.preload['websocket.' .. name] =
        assert(love.filesystem.load('mod/vendor/websocket/' .. name .. '.lua'))
end

package.preload.dkjson = assert(love.filesystem.load('mod/vendor/dkjson.lua'))

local Bridge = require('balatro_stagehand.bridge')
local GameService = require('balatro_stagehand.game_service')
local Errors = require('balatro_stagehand.errors')
local Script = require('balatro_stagehand.love_script')

Errors.install()

local bridge, root, runtime, crash
local position = { kind = 'FIXTURE', ready = true }

function love.load()
    local config = require('balatro_stagehand.server_config').read()
    local resources_path = os.getenv('FIXTURE_RESOURCES')
    local assets
    if resources_path then
        local file = assert(io.open(resources_path, 'rb'))
        local source = file:read('*a')
        file:close()
        local resources = assert(
            loadstring(source, '=[lovely balatro_stagehand.resources "' .. resources_path .. '"]')
        )()
        assets = resources.public_assets()
    end

    bridge = Bridge.new({
        token = config.requireToken and require('balatro_stagehand.access_token').get() or nil,
        host = config.host,
        instance = 'fixture',
        port = config.port,
        assets = assets,
    })
    local Runtime = require('balatro_stagehand.love_runtime')
    runtime = bridge:register('LoveRuntime', 'LoveRuntime', Runtime, Runtime.info, { fatal = true })
    bridge:register('LoveScript', 'LoveScript', Script)
    Errors.notify = function(fatal)
        bridge:emit(runtime, 'fatal', fatal)
        bridge.transport:flush()
    end

    local actions = {}
    function actions:start(name, params)
        if name ~= 'playHand' then
            Bridge.fail(Bridge.INVALID_PARAMS, 'Only playHand is available in this fixture')
        end

        if params.fail then
            crash = true
        else
            self.latest = { action = 'test', status = 'completed', state = position }
            bridge:emit(root, 'completed', self.latest)
        end

        return { action = 'test', status = 'accepted' }
    end

    local function unavailable()
        Bridge.fail(Bridge.INVALID_PARAMS, 'No run in this fixture')
    end

    local state = {
        read = function()
            return position
        end,
        inspect_card = unavailable,
        blinds = unavailable,
        hand_types = unavailable,
        deck = unavailable,
    }
    local options = { read = unavailable, set = unavailable }
    local operations = GameService.operations(state, actions, options, unavailable, function()
        return { fixture = true }
    end)
    operations.setPosition = function(params)
        position = params
        bridge:emit(root, 'changed', position)

        return true
    end

    operations.echo = function(params)
        return params
    end

    root = bridge:register(
        'Balatro',
        'Balatro',
        operations,
        state.read,
        { completed = true, changed = true },
        GameService.operation_info
    )

    local port = bridge.transport:endpoints()[1].port

    print('FIXTURE_READY ' .. port)
    io.stdout:flush()
end

function love.update()
    if crash then
        error('controlled native fatal')
    end

    bridge:update()
    love.timer.sleep(0.001)
end
