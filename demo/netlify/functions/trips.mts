// GET/POST /api/trips, GET/DELETE /api/trips/:id
import type { Config, Context } from '@netlify/functions'
import { handleTrips } from '../../server/handlers'
import { productionDeps } from '../../server/netlify-deps'

export default async (req: Request, context: Context) => handleTrips(req, context.params.id, productionDeps(req))

export const config: Config = {
  path: ['/api/trips', '/api/trips/:id'],
  method: ['GET', 'POST', 'DELETE'],
}
