export interface Point { latitude: number; longitude: number }

export function point(longitude: unknown, latitude: unknown): Point | undefined {
  if (typeof longitude !== 'number' || typeof latitude !== 'number' || !Number.isFinite(longitude) || !Number.isFinite(latitude)) return
  if (Math.abs(longitude) <= 180 && Math.abs(latitude) <= 90) return { longitude, latitude }
}

export function mapLink({ latitude, longitude }: Point) {
  return 'https://www.openstreetmap.org/?mlat=' + latitude + '&mlon=' + longitude + '#map=16/' + latitude + '/' + longitude
}
