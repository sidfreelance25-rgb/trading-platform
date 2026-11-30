import assert from 'node:assert/strict'

const base = process.env.SIMULATOR_TEST_URL || 'http://127.0.0.1:3000'
const count = Number(process.env.SIMULATOR_LOAD_CLIENTS || 50)
assert.ok(Number.isInteger(count) && count > 0 && count <= 500)
const instruments = ['EURUSD', 'GBPUSD', 'USDJPY']

async function readMarket(index) {
  const url = new URL('/ws/market/' + instruments[index % instruments.length], base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  const start = performance.now()
  const ws = new WebSocket(url)
  try {
    let sequence = 0
    let first = 0
    let received = 0
    return await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Market stream timed out')), 10000)
      const stop = callback => value => {
        clearTimeout(timeout)
        callback(value)
      }
      ws.addEventListener('error', stop(() => reject(new Error('Market socket failed'))))
      ws.addEventListener('close', stop(() => reject(new Error('Market socket closed early'))))
      ws.addEventListener('message', event => {
        try {
          const message = JSON.parse(event.data)
          assert.ok(message.sequence > sequence)
          sequence = message.sequence
          if (++received === 1) first = performance.now() - start
          if (received === 5) stop(resolve)(first)
        } catch (error) {
          stop(reject)(error)
        }
      })
    })
  } finally {
    ws.close()
  }
}

const timings = (await Promise.all(Array.from({ length: count }, (_, index) => readMarket(index)))).sort((a, b) => a - b)
console.log(JSON.stringify({
  sockets: count, ticksPerSocket: 5, firstTickMedianMs: Math.round(timings[Math.floor(count / 2)]),
  firstTickP95Ms: Math.round(timings[Math.ceil(count * 0.95) - 1]),
}))
