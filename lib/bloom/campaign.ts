export const DAILY_LIMIT=400;
export const OPEN="2026-12-24T00:00:00+08:00";
export const CLOSE="2027-01-11T00:00:00+08:00";
export function campaign(now:number){
  const day=Math.floor((now+28800000)/86400000);
  const phase=now<Date.parse(OPEN)?"early":now>=Date.parse(CLOSE)?"ended":"open";
  return {day,phase,resetAt:(day+1)*86400000-28800000} as const;
}
export type Availability=ReturnType<typeof campaign>&{generated:boolean;remaining:number};
