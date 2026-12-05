// The five stall events (same data the local server seeds).
const EVENTS = [
  ['bingo', 'Anime Bingo', 'bingo', 'One against one. Find the number on the poster and name its anime first. 12 seconds each.', 'home', '#1B2A52', '#E8C47A'],
  ['amq', 'Anime Music Quiz', 'amq', 'Hear a song for 20 seconds and name the anime. Play solo or in a room.', 'yourname', '#14305C', '#F4B6C6'],
  ['meme', 'Link the Meme', 'meme', 'Drag each caption onto its meme. 20 memes, 15 captions, 5 minutes. Anime or Genshin.', 'jjk', '#22122F', '#C9A0E8'],
  ['shiritori', 'Anime Shiritori', 'shiritori', 'Name a character or anime that starts with the last letter.', 'realm-anime', '#1A1030', '#F4B6C6'],
  ['trivia', 'Trivia Quiz', 'trivia', '25 multiple-choice questions, 13 seconds each. Anime or Genshin.', 'mondstadt', '#14284A', '#D3BC8E'],
];
export const events = EVENTS.map(([id, name, kind, blurb, scene, t1, t2], sort) => ({
  id, realm: 'anime', name, blurb, status: 'open', timeLimit: 20, sort, kind,
  theme: { name, scene, tint: [t1, t2], bg: `/media/anime/${id}.jpg`, video: `/media/anime/${id}.mp4`, bgm: `/media/anime/${id}.mp3`, char: `/media/anime/${id}-char.webp` },
}));
export const realms = [{ id: 'anime', name: 'Anime', blurb: '', tint: ['#3A2350', '#C0558A'] }];
