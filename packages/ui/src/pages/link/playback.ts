/** A video's length as a player shows it: "4:05", "1:02:09". */
export function playbackTime(seconds: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  return `${hours ? hours + ":" + two(minutes) : minutes}:${two(seconds % 60)}`;
}
