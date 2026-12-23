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
  filipa: { id: "u-filipa", email: "filipa.nunes@example.edu", first_name: "Filipa", last_name: "Nunes" },
  gil: { id: "u-gil", email: "gil.ramos@example.edu", first_name: "Gil", last_name: "Ramos" },
} as const;

/**
 * New accounts: they see only the rows that name them in `seen_by`, not the
 * rows the rest of the demo shares, such as the class and its sessions.
 */
export const FRESH = new Set(["u-filipa", "u-gil"]);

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
