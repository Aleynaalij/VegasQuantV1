// Browser routing cannot intercept the initial Server Component read.
export async function seedSchedule(game) {
  const response = await fetch("http://127.0.0.1:54321/__stub/nba-game", {
    method: "POST",
    body: JSON.stringify(game),
  });
  if (!response.ok) throw new Error("Could not seed the local NBA fixture");
}
