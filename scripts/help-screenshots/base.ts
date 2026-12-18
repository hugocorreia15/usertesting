/** The people and the calendar that every invented study here shares. */

const T0_MS = Date.parse("2026-09-08T09:00:00Z");
export const T0 = "2026-09-08T09:00:00Z";
export const at = (hours: number) => new Date(T0_MS + hours * 3600_000).toISOString();

export const USERS = {
  ana: { id: "u-ana", email: "ana.silva@example.edu", first_name: "Ana", last_name: "Silva" },
  bruno: { id: "u-bruno", email: "bruno.costa@example.edu", first_name: "Bruno", last_name: "Costa" },
  carla: { id: "u-carla", email: "carla.mendes@example.edu", first_name: "Carla", last_name: "Mendes" },
  diogo: { id: "u-diogo", email: "diogo.rocha@example.edu", first_name: "Diogo", last_name: "Rocha" },
  eva: { id: "u-eva", email: "eva.martins@example.edu", first_name: "Eva", last_name: "Martins" },
} as const;

export function userFor(as: string | null) {
  const u = USERS[(as as keyof typeof USERS) ?? "ana"] ?? USERS.ana;
  return {
    id: u.id,
    email: u.email,
    aud: "authenticated",
    role: "authenticated",
    created_at: T0,
    app_metadata: {},
    user_metadata: { first_name: u.first_name, last_name: u.last_name },
  };
}
