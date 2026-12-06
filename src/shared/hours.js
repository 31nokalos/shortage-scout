// Opening hours of a pharmacy, worked out from the visitor's clock each time they are read.
// The page, the bridge frame and the reservation window all use this one module, so the
// agent, the page and the window always agree on whether the pharmacy is open.

export const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * Minutes since midnight of an "HH:MM" text.
 *
 * :param hhmm: Such as "08:30".
 * :return: The minutes.
 */
function minutes(hhmm) {
  const [h, m] = String(hhmm).split(":").map(Number);
  return h * 60 + m;
}

/**
 * A date as "YYYY-MM-DD" in the visitor's time zone.
 *
 * :param date: A Date.
 * :return: The ISO date text.
 */
export function isoDate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * A date as "Tue, Nov 10, 2026".
 *
 * :param date: A Date.
 * :return: The readable date.
 */
export function readableDate(date) {
  return date.toLocaleDateString("en-US", {weekday: "short", month: "short", day: "numeric", year: "numeric"});
}

/**
 * The opening status of a pharmacy at a moment.
 *
 * :param hours: The weekly hours, such as {"mon": ["08:00", "18:30"], "sun": null}.
 * :param now: The moment, a Date. Defaults to now.
 * :return: {open_now, today_hours, closes_at, next_opening, summary}, all plain text.
 */
export function openingStatus(hours, now = new Date()) {
  const today = hours[DAYS[now.getDay()]];
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const openNow = !!today && nowMin >= minutes(today[0]) && nowMin < minutes(today[1]);
  let nextOpening = "";
  if (!openNow) {
    for (let i = 0; i < 8; i += 1) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const h = hours[DAYS[day.getDay()]];
      if (!h) {
        continue;
      }
      if (i === 0 && nowMin >= minutes(h[0])) {
        continue;
      }
      nextOpening = i === 0 ? `today at ${h[0]}` : i === 1 ? `tomorrow at ${h[0]}` : `${DAY_NAMES[day.getDay()]} at ${h[0]}`;
      break;
    }
  }
  const todayHours = today ? `${today[0]}–${today[1]}` : "closed today";
  return {
    open_now: openNow,
    today_hours: todayHours,
    closes_at: openNow ? today[1] : "",
    next_opening: nextOpening,
    summary: openNow ? `Open now until ${today[1]}` : `Closed now, opens ${nextOpening}`,
  };
}

/**
 * Until when a reservation made now is held: closing time today, or noon of the next
 * opening day when the pharmacy is closed now.
 *
 * :param hours: The weekly hours.
 * :param now: The moment, a Date.
 * :return: Readable text, such as "today until 23:00".
 */
export function heldUntil(hours, now = new Date()) {
  const status = openingStatus(hours, now);
  if (status.open_now) {
    return `today until ${status.closes_at}`;
  }
  if (!status.next_opening) {
    return "until further notice: please call the pharmacy";
  }
  return `${status.next_opening.replace(/ at .*/, "")} until 12:00 (we open ${status.next_opening})`;
}

/**
 * The week's hours as readable lines, Monday first.
 *
 * :param hours: The weekly hours.
 * :return: Lines such as "Monday 08:00–18:30".
 */
export function weekLines(hours) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return order.map((i) => {
    const h = hours[DAYS[i]];
    return `${DAY_NAMES[i]} ${h ? `${h[0]}–${h[1]}` : "closed"}`;
  });
}
