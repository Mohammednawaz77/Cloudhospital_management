import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import express from 'express'
import { authRouter } from './routes/auth.js'
import { adminRouter } from './routes/admin.js'
import { clinicalRouter } from './routes/clinical.js'
import { moduleRouter } from './routes/modules.js'

const app = express()
app.disable('x-powered-by')
app.use('/api', (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cache-Control', 'no-store')
  next()
})
app.use(express.json({ limit: '200kb' }))

app.get('/api/health', (req, res) => {
  res.json({ ok: true })
})

app.use('/api/auth', authRouter)
app.use('/api', adminRouter)
app.use('/api', clinicalRouter)
app.use('/api', moduleRouter)
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found.' })
})

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/dist')
if (fs.existsSync(dist)) {
  app.use(express.static(dist))
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next()
    res.sendFile(path.join(dist, 'index.html'))
  })
}

app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'The request could not be read.' })
  }
  console.error(err)
  return res.status(500).json({ error: 'Something went wrong. Please try again.' })
})

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : ''
const thisFile = path.resolve(fileURLToPath(import.meta.url))
if (invoked === thisFile) {
  const port = Number(process.env.PORT || 3001)
  const host = process.env.HOST || '127.0.0.1'
  app.listen(port, host, () => {
    console.log(`CloudHospital API ready at http://${host}:${port}`)
  })
}

export { app }
