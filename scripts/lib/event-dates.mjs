import { matchesProviderFight, normalizeName, validDate } from '../../src/lib/event-data.mjs';
import { sameBout } from './card-coverage.mjs';

// The calendar uses the venue's day. US listings may start on the day before.
// Only accept a different day when the provider instant verifies the local date.
function venueZone(event) {
  const city = normalizeName(event.loc?.split(',')[0] || event.city);
  return ({
    sydney: 'Australia/Sydney', melbourne: 'Australia/Melbourne',
    perth: 'Australia/Perth', brisbane: 'Australia/Brisbane',
    auckland: 'Pacific/Auckland', tokyo: 'Asia/Tokyo',
    singapore: 'Asia/Singapore', macau: 'Asia/Macau', macao: 'Asia/Macau',
  })[city];
}

export function listingDates(event) {
  if (!validDate(event.date)) return [];
  const previous = new Date(Date.parse(event.date) - 86400000).toISOString().slice(0, 10);
  return venueZone(event) ? [event.date, previous] : [event.date];
}

export function localEventDay(event, instant) {
  const timeZone = venueZone(event);
  return timeZone && Number.isFinite(Date.parse(instant)) &&
    new Intl.DateTimeFormat('en-CA', {timeZone}).format(new Date(instant)) === event.date;
}

export class MissingScoreboard extends Error {}

// An unlisted event outside the two-week window must not freeze all results.
// The existing card stays flagged and is excluded from upcoming-fight promotions.
export function canDeferScoreboard(error, event, now = Date.now()) {
  return error instanceof MissingScoreboard && !event.espnEventId && validDate(event.date) &&
    Date.parse(event.date) - now > 14 * 86400000 &&
    Boolean(event.fightCard?.some(fight => sameBout(fight, event)));
}

export async function findScoreboard(event, read) {
  for (const date of listingDates(event)) {
    const url = 'https://site.api.espn.com/apis/site/v2/sports/mma/ufc/scoreboard?dates=' + date.replaceAll('-', '');
    const data = await read(url);
    if (!Array.isArray(data.events)) throw new Error('Invalid ESPN scoreboard');
    const matches = data.events.filter(candidate =>
      candidate.id && (!event.espnEventId || String(candidate.id) === String(event.espnEventId)) &&
      candidate.competitions?.some(c => matchesProviderFight(c, event)) &&
      (date === event.date || (localEventDay(event, candidate.date) &&
        normalizeName(candidate.competitions[0]?.venue?.address?.city) === normalizeName(event.loc?.split(',')[0] || event.city))));
    if (matches.length > 1) throw new Error('Ambiguous ESPN event');
    if (matches.length === 1) return { match: matches[0], url };
  }
  throw new MissingScoreboard('No matching main fight; previous card retained');
}
