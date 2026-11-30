// GET/PUT/DELETE /api/trips/:id/photo — cover photo in Netlify Blobs
import type { Config, Context } from '@netlify/functions'
import { handlePhoto } from '../../server/handlers'
import { productionDeps, serverError } from '../../server/netlify-deps'

export default async (req: Request, context: Context) => {
  try {
    return await handlePhoto(req, context.params.id, productionDeps(req))
  } catch (e) {
    return serverError(e)
  }
}

export const config: Config = {
  path: '/api/trips/:id/photo',
  method: ['GET', 'PUT', 'DELETE'],
}
