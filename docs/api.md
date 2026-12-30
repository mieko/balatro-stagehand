# Stagehand API in Balatro

Download [client.mjs](./client.mjs) from the game's Stagehand address.
Use `connect()` to [play Balatro](./game.md) or `connectStagehand()` to inspect the services
the game offers. Both are in the same module.

```js
import { connectStagehand } from './client.mjs';

const client = await connectStagehand('http://localhost:27121');
try {
  console.log(await client.listServices());
  const game = client.service('Balatro');
  if (game) console.log(await game.invoke('state'));
} finally {
  client.close();
}
```

For authentication, use **Copy Connection URL** and pass the full URL to
`connectStagehand(url)` or `connect(url)`. The client decodes `#token=...`
once as UTF-8 and sends the token in `session.hello`. The HTTP and WebSocket
addresses omit the fragment. The default loopback listener accepts a connection
without a token. Remote listening requires authentication.

`connect` requires the complete Balatro game API, including settings and
action recovery. Developer services remain optional. For a partial host use
`connectStagehand`. Use `client.listServices()` for descriptors and `client.service(label)` for
a generic service. It supports `describe()`, `observe()`, `invoke(operation, params)`
and `subscribe(event, listener)`. Await a subscription to get its unsubscribe
function. Balatro speaks the shared protocol using JSON data. See the
[game reference](./game.md) for the LÖVE services and local JS bindings.

## Wire protocol 2

Given the HTTP or HTTPS base address, open `/rpc` on the same host and port
using `ws` or `wss`. The listener rejects upgrades carrying an `Origin` header.
Use a native client without that header. WebSocket version 13 carries UTF-8
JSON-RPC 2.0 text messages up to 8 MiB. The server supports continuation frames and
rejects binary messages and frame extensions.

The discovery page at `/` and the files it links are public downloads. The
WebSocket handshake establishes the transport. Start the RPC session within
five seconds of the connection:

```json
{
  "jsonrpc": "2.0",
  "id": "1",
  "method": "session.hello",
  "params": { "protocol": 2 }
}
```

Add `token` to the parameters when the listener requires authentication.
The hello result includes the protocol, the running instance identity,
`clock: { processFrame, monotonicMs }`, engine metadata and the registered
endpoint descriptors. Descriptors have opaque
`id`, `label`, `contract`, `operations`, `operationInfo`, `events` and
an API `version`. The Balatro 2.0.0 mod exposes version `"2"` of its services.
Use the `id` to address a service.

| Method               | Named parameters                        | Result                       |
| -------------------- | --------------------------------------- | ---------------------------- |
| `session.hello`      | `protocol:2`, optional `token`          | Session snapshot             |
| `services.list`      | none                                    | Fresh registered descriptors |
| `service.describe`   | `id` handle                             | Descriptor                   |
| `service.observe`    | `id` handle                             | `{id,value,clock}`           |
| `service.invoke`     | `id`, `operation`, optional `params:{}` | Registered operation's value |
| `events.subscribe`   | `id`, `event`, `subscription`           | `true` when ready            |
| `events.unsubscribe` | `subscription`                          | Whether removed              |

Choose a fresh `subscription` string (1–64 UTF-8 bytes) on this connection.
Start routing by ID before subscribing and wait for acknowledgment before
submitting a move. Use that ID to unsubscribe even if the reply was lost.

Balatro moves and LoveScreen captures return an accepted `action` ID.
Their `completed` event carries the same ID, sometimes before the reply.
Use `perform` on a generic service to await that result, or `start` to get
the ID and a `finished` promise. The game client handles sequencing and
choice boundaries for you.

If an invocation ran and its result cannot be sent, the RPC error includes
`data.submitted: true` (`error.submitted` in JS). This also applies to
LoveScript errors once the script starts executing. A lost batch can include
both executed calls and refusals. Check each error separately and never
automatically replay a submitted action.

Published events arrive as `events.published` notifications with
`{subscription,id,event,value,clock}`. Subscriptions belong to the connection.
Native work may survive a disconnect or timeout. Inspect the current position
before retrying a gameplay command. See the [Balatro game reference](./game.md)
for completion and recovery.
