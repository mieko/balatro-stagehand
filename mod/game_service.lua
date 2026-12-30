local json = require('dkjson')
local Bridge = require('balatro_stagehand.bridge')
local GameService = {}

local function settings(peer)
    return {
        autoskip = peer.autoskip or false,
        discoveryLabels = peer.discovery_labels or false,
    }
end

local toggle =
    { signature = { parameters = { { name = 'enabled', type = 'bool' } }, returns = 'dictionary' } }

local function enabled(params)
    if
        type(params.enabled) ~= 'boolean'
        or next(params) ~= 'enabled'
        or next(params, 'enabled') ~= nil
    then
        Bridge.fail(Bridge.INVALID_PARAMS, 'Expected only an enabled boolean')
    end

    return params.enabled
end

GameService.operation_info = { setAutoskip = toggle, setDiscoveryLabels = toggle }

function GameService.operations(state, actions, options, run_options, info)
    local last_broadcast
    local operations = {
        state = function()
            local value = state:read()

            -- A spectator may see a different hand between samples. Wake it
            -- even if the table returns to the last broadcast before the next tick.
            if last_broadcast and json.encode(value) ~= last_broadcast then
                last_broadcast = nil
            end

            return value
        end,
        inspectCard = function(params)
            return state:inspect_card(params.ref)
        end,
        blinds = function()
            return state:blinds()
        end,
        handTypes = function()
            return state:hand_types()
        end,
        deck = function(params)
            return state:deck(params.remaining)
        end,
        runOptions = run_options,
        options = function()
            return options:read()
        end,
        setOptions = function(params)
            return options:set(params)
        end,
        settings = function(_, peer)
            return settings(peer)
        end,
        setAutoskip = function(params, peer)
            peer.autoskip = enabled(params)

            return settings(peer)
        end,
        setDiscoveryLabels = function(params, peer)
            peer.discovery_labels = enabled(params)

            return settings(peer)
        end,
        info = info,
        operation = function()
            if actions.pending then
                return {
                    action = actions.pending.action,
                    kind = actions.pending.kind,
                    status = 'running',
                }
            end

            return actions.latest
        end,
    }

    for _, operation in ipairs({
        'decision',
        'startRun',
        'continueRun',
        'selectBlind',
        'playHand',
        'discard',
        'cashOut',
        'leaveShop',
        'buy',
        'sell',
        'useConsumable',
        'pickPackCard',
        'skipPack',
        'rerollShop',
        'skipBlind',
        'rerollBoss',
        'choose',
        'reorderJokers',
        'reorderHand',
        'reorderConsumables',
        'selectCards',
        'sortHand',
        'buyAndUse',
        'continueEndless',
        'returnToMenu',
    }) do
        local name = operation
        operations[name] = function(params, peer)
            return actions:start(name, params, peer)
        end
    end

    local function sample(listening)
        if not listening then
            last_broadcast = nil
            return
        end

        local ok, value = pcall(state.read, state)
        if not ok then
            value =
                { kind = 'ERROR', ready = false, error = 'Observation failed: ' .. tostring(value) }
        end

        local encoded = json.encode(value)
        if encoded ~= last_broadcast then
            last_broadcast = encoded
            return value
        end
    end

    return operations, sample
end

return GameService
