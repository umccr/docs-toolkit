/**
 * Server-sent events, as OrcaSonar streams an answer: `event:` and `data:` lines, each event ended by a blank line,
 * with JSON data. Read with the stream's own reader, since EventSource can only GET and cannot send the token.
 */

/** What to do with an event: true when it ends the stream, so reading stops there. */
export type EventHandler = (name: string, data: unknown) => boolean | void;

/**
 * Reads `response`'s body, calling onEvent(name, data) for each event and onChunk() whenever bytes arrive. Reading
 * stops at the end of the stream, or at the first event for which onEvent returns true; the connection is then let go
 * rather than left for the server to close.
 */
export async function readEvents(response: Response, onEvent: EventHandler, onChunk?: () => void): Promise<void> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;

  const dispatch = (block: string) => {
    let name = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith('event:')) name = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (data.length === 0) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(data.join('\n'));
    } catch {
      parsed = data.join('\n');
    }
    finished = onEvent(name, parsed) === true;
  };

  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) {
      if (buffer.trim()) dispatch(buffer);
      return;
    }
    onChunk?.();
    buffer += decoder.decode(chunk.value, { stream: true }).replace(/\r\n/g, '\n');
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1 && !finished) {
      dispatch(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
    }
    if (finished) {
      await reader.cancel().catch(() => undefined);
      return;
    }
  }
}
