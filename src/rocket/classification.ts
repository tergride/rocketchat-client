import type { Json } from './json'

// Old servers can redact attribute values or supply only a flag. Neither implies unrestricted access.
export function hasRoomRestrictions(room: Json, response?: Json) {
  const present = (value: unknown) => Array.isArray(value) ? value.length > 0 : value != null
  return room.abacAttributesRedacted === true || room.hasAbacAttributes === true ||
    present(room.abacAttributes) || present(response?.abacRequiredAttributes)
}
