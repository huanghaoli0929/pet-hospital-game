// Builders for string keys computed from config ids (pure, no Phaser): used by the scenes and by
// tools/string-keys.test.ts, which checks every key they can produce exists in src/data/ui-strings.json.
export const keyOf = (id: string) => id.replace(/[A-Z]/g, (c) => '_' + c).toUpperCase(); // sorePaw -> SORE_PAW
export const roomKey = (room: string) => `ROOM_${keyOf(room)}`;
export const caseKey = (condition: string) => `CASE_${keyOf(condition)}`;
export const resultKeys = (stars: number) => ({ h1: `RESULT_STAR${stars}_H1`, sub: `RESULT_STAR${stars}_SUB` });
