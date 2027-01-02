export const nicknames = ['Zoshua', 'Top', 'Person 3'] as const
export type Nickname = typeof nicknames[number]
export type Message = { id: number; nickname: Nickname; body: string; created_at: string }
export type History = { messages: Message[]; hasOlder: boolean }
export const pageSize = 50

// A send response and a realtime event can deliver the same row, in either order.
export function mergeMessages(existing: Message[], incoming: Message[]) {
  const rows = new Map(existing.map((message) => [message.id, message]))
  for (const message of incoming) rows.set(message.id, message)
  return [...rows.values()].sort((a, b) => a.id - b.id)
}

// Queries return newest first, with one lookahead row for the history button.
export function mergePage(current: History, rows: Message[], before?: number): History {
  const page = rows.slice(0, pageSize)
  const hasOlder = rows.length > pageSize
  if (before !== undefined) {
    if (current.messages[0]?.id !== before) return current
    return { messages: mergeMessages(current.messages, page), hasOlder }
  }

  if (!hasOlder) return { messages: mergeMessages(current.messages, page), hasOlder: false }

  const oldest = page[pageSize - 1].id
  const overlap = current.messages.some((message) => message.id === oldest)
  // If more than a page arrived while disconnected, let the user page back
  // through the gap instead of stitching two non-adjacent ranges together.
  const keepHistory = overlap && current.messages[0].id < oldest
  const keep = keepHistory ? current.messages : current.messages.filter((message) => message.id >= oldest)
  return { messages: mergeMessages(keep, page), hasOlder: keepHistory ? current.hasOlder : hasOlder }
}
