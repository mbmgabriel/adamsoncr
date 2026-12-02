// Fixed-window limits for this app's single Node process. See deployment docs for replicas.
function rateLimit({ limit, windowMs, key = req => req.ip, now = Date.now, capacity = 10000 }) {
  const buckets = new Map();
  return (req, res, next) => {
    const time = now();
    for (const [id, bucket] of buckets) if (bucket.until <= time) buckets.delete(id);
    const id = key(req);
    let bucket = buckets.get(id);
    if (!bucket && buckets.size < capacity) {
      bucket = { count: 0, until: time + windowMs };
      buckets.set(id, bucket);
    }
    if (!bucket || bucket.count >= limit) {
      const retry = Math.max(1, Math.ceil(((bucket?.until || time + windowMs) - time) / 1000));
      res.set('Retry-After', String(retry));
      return res.status(429).json({ message: `Too many attempts. Try again in ${retry} seconds.` });
    }
    bucket.count++;
    next();
  };
}
module.exports = rateLimit;
