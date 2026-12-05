import { isDatabaseHealthy } from '../config/database.js';

export function createHealthController({ db }) {
  return {
    getHealth(req, res) {
      if (!isDatabaseHealthy(db)) {
        return res.status(503).json({ status: 'error', database: 'unreachable' });
      }
      return res.json({ status: 'ok', database: 'connected' });
    },
  };
}
