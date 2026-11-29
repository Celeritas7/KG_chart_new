// Preserve F2D3D2's historical response assertions while exercising the same
// reservation/receipt implementation used by F2E2f's production Edge router.
// The new HTTP route additionally identifies every trusted outcome by revision.
import { makePronunciationProtocol } from '../../supabase/functions/kg-pronounce/protocol.mjs';

export function makePronunciationCandidate(deps) {
  const handle = makePronunciationProtocol(deps);
  return async (authHeader, body) => {
    const response = await handle(authHeader, body);
    const result = { ...response.body };
    delete result.expected_revision;
    if (result.ok !== true) delete result.request_id;
    return { ...response, body: result };
  };
}
