import type { FastifyRequest, preHandlerHookHandler } from 'fastify';

import type { AccessTokenPayload } from '../modules/identity/types';

function unauthorized(message: string): Error {
  return Object.assign(new Error(message), { statusCode: 401 });
}

export async function getAccessTokenPayload(request: FastifyRequest): Promise<AccessTokenPayload> {
  await request.jwtVerify();

  if (request.user.tokenType !== 'access') {
    throw unauthorized('Access token required');
  }

  return request.user;
}

export const requireAuthentication: preHandlerHookHandler = async (request) => {
  await getAccessTokenPayload(request);
};
