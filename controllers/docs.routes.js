import { Router } from 'express';

const router = Router();

export const routes = [
  // health
  { ________________________________: 'health' },
  { method: 'GET', path: '/health' },

  // auth & users
  // users (admin-only list)
  { ________________________________: 'Auth & users' },
  { method: 'GET', path: '/api/users' },
  { method: 'GET', path: '/api/users/:id' },
  { method: 'POST', path: '/api/login' },
  { method: 'POST', path: '/api/register' },
  { method: 'GET', path: '/api/me' },
  { method: 'POST', path: '/api/refresh' },

  // Face ID / Touch ID (passkeys)
  { ________________________________: 'Passkeys' },
  { method: 'POST', path: '/api/passkeys/register/options' },
  { method: 'POST', path: '/api/passkeys/register/verify' },
  { method: 'POST', path: '/api/passkeys/login/options' },
  { method: 'POST', path: '/api/passkeys/login/verify' },
  { method: 'GET', path: '/api/me/passkeys' },
  { method: 'DELETE', path: '/api/me/passkeys/:id' },

  // scenarios
  { ________________________________: 'Scenarios' },
  { method: 'GET', path: '/api/scenarios' },
  { method: 'GET', path: '/api/scenarios/:id' },
  { method: 'GET', path: '/api/scenarios/:id/full' },
  // scenario -> communes aggregated pins (map dataset) (supports ?published=1)
  { method: 'GET', path: '/api/scenarios/communes' },
  { method: 'POST', path: '/api/scenarios' },
  { method: 'PUT', path: '/api/scenarios/:id' },
  { method: 'DELETE', path: '/api/scenarios/:id' },

  // missions
  { ________________________________: 'Missions' },
  { method: 'GET', path: '/api/scenarios/:id/missions' },
  { method: 'GET', path: '/api/missions/:id' },
  { method: 'POST', path: '/api/scenarios/:id/missions' },
  { method: 'PUT', path: '/api/missions/:id' },
  { method: 'DELETE', path: '/api/missions/:id' },
  { method: 'PUT', path: '/api/scenarios/:id/missions/reorder' },

  // blocks
  { ________________________________: 'Blocks' },
  { method: 'GET', path: '/api/scenarios/:id/intro' },
  { method: 'GET', path: '/api/scenarios/:id/outro' },
  { method: 'GET', path: '/api/missions/:id/blocks' },
  { method: 'POST', path: '/api/scenarios/:id/intro/blocks' },
  { method: 'POST', path: '/api/scenarios/:id/outro/blocks' },
  { method: 'POST', path: '/api/missions/:id/blocks' },
  { method: 'PUT', path: '/api/blocks/:id' },
  { method: 'DELETE', path: '/api/blocks/:id' },
  { method: 'PUT', path: '/api/scenarios/:id/intro/blocks/reorder' },
  { method: 'PUT', path: '/api/scenarios/:id/outro/blocks/reorder' },
  { method: 'PUT', path: '/api/missions/:id/blocks/reorder' },

  // progress & bookmarks
  { ________________________________: 'Progress & bookmarks' },
  { method: 'POST', path: '/api/scenarios/:id/start' },
  { method: 'POST', path: '/api/scenarios/:id/bookmark' },
  { method: 'DELETE', path: '/api/scenarios/:id/bookmark' },
  { method: 'GET', path: '/api/scenarios/:id/progress' },
  { method: 'POST', path: '/api/missions/:id/complete' },
  { method: 'GET', path: '/api/me/scenarios' },

  // mission prerequisites
  { ________________________________: 'Mission prerequisites' },
  { method: 'PUT', path: '/api/missions/:id/prerequisites' },
  { method: 'GET', path: '/api/missions/:id/prerequisites' },

  // players
  { ________________________________: 'Players' },
  { method: 'GET', path: '/api/me/player' },
  { method: 'PUT', path: '/api/me/player' },
  { method: 'GET', path: '/api/players' },
  { method: 'GET', path: '/api/players/:id' },

  // communes (read-only)
  { ________________________________: 'Communes' },
  { method: 'GET', path: '/api/communes' },
  { method: 'GET', path: '/api/communes/:id' },
  { method: 'GET', path: '/api/scenarios/:id/communes' },
  { method: 'POST', path: '/api/scenarios/:id/communes' },

  // admin
  { ________________________________: 'Admin' },
  // removed: /api/admin/users (now /api/users is admin-only)
  { method: 'PUT', path: '/api/users/:id/role' },
  // friends
  { ________________________________: 'Friends' },
  { method: 'GET', path: '/me/friends' },
  { method: 'GET', path: '/friends/:nickname' },
  { method: 'POST', path: '/friends/add' },
];

router.get('/docs', async (_req, res) => {
  return res.status(200).json(routes);
});

export default router;
