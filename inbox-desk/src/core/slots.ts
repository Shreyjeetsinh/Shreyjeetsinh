const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2027-01-07T14:00" is the shop's own local time. It is never turned into another time zone. */
export function slotLabel(start: string): string {
  const [y, m, d, h, min] = start.match(/\d+/g)!.map(Number) as [number, number, number, number, number];
  return `${DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]} at ${h}:${String(min).padStart(2, "0")}`;
}
