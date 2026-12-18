const ADJ = ["Neon", "Bass", "Velvet", "Lagos", "Disco", "Midnight", "Golden", "Echo", "Turbo", "Cosmic", "Groovy", "Electric", "Lunar", "Funky", "Amber", "Jollof", "Afro", "Shaku", "Zanku", "Log"];
const NOUN = ["Lynx", "Falcon", "Panther", "Comet", "Gazelle", "Mango", "Rhythm", "Drum", "Owl", "Tiger", "Kudu", "Cheetah", "Dancer", "Vibe", "Wave", "Pulse", "Star", "Hawk", "Fox", "Groove"];

export function funName(rand: () => number = Math.random): string {
  return ADJ[Math.floor(rand() * ADJ.length)] + NOUN[Math.floor(rand() * NOUN.length)];
}

export function cleanNickname(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.replace(/[^\p{L}\p{N} _.-]/gu, "").trim().slice(0, 20);
  return s.length >= 2 ? s : null;
}
