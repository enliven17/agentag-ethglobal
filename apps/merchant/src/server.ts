import app from './app.ts'

const BASE = process.env.MERCHANT_URL ?? 'http://localhost:4021'

// Express 5 hands listen errors to this callback; a busy port must stop the process, not pass as started
app.listen(Number(new URL(BASE).port || 4021), (err?: Error) => {
  if (err) throw err
  console.log(`merchant on ${BASE}`)
})
