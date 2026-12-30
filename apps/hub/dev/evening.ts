const EVENING = 20;
const DAY_HOURS = 24;
const EAST_MOST = 12;

/**
 * A time zone where it is evening now. A list in groups of days has few rows under Today just after
 * midnight, so what is drawn or measured there would hang on the hour.
 */
export const eveningZone = () => {
  const ahead = EVENING - new Date().getUTCHours();
  const east = ahead > EAST_MOST ? ahead - DAY_HOURS : ahead;

  return `Etc/GMT${east > 0 ? "-" : "+"}${Math.abs(east)}`;
};
