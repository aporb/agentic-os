import { ElevenLabsClient } from "@elevenlabs/elevenlabs-js";

/**
 * Server-side ElevenLabs client. The SDK reads ELEVENLABS_API_KEY from the
 * environment; Next.js loads it from .env at startup. Import this only from
 * route handlers or other server code, never from a client component.
 */
let client: ElevenLabsClient | null = null;

export function elevenlabs(): ElevenLabsClient {
  if (!client) client = new ElevenLabsClient();
  return client;
}
