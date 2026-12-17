export function fail(res, status, error, extra) {
  return res.status(status).json(extra ? { error, ...extra } : { error })
}

export function wrap(fn) {
  return (req, res) => {
    try {
      return fn(req, res)
    } catch (err) {
      console.error(err)
      return res.status(500).json({ error: 'Something went wrong. Please try again.' })
    }
  }
}
