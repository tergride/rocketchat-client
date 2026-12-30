const symbols: Record<string, string> = {}
const pairs = [
  ['🙂', ':) :-) :] =] =)'], ['😄', ':D :-D =D'], ['😂', ":') :'-)"], ['😘', ':-* :* :^* =*'],
  ['😛', ':-P :P :-Þ :Þ :-b :b =P'], ['😞', ':-( :( :-[ :[ =( >:['], ['😕', ':-/ :-. :/ :\\ :L =/ =\\ =L >:\\ >;/'],
  ['😢', ":'( ;( ;-("], ['😠', ':@ >:( >:-('], ['😳', ':$ =$'], ['😶', ':-X :X :-# :# =X =#'],
  ['😮', ':-O :O >:O O_O'], ['😆', '>:) >;) >:-) >=) XD xD X-D'], ['😣', '>.<'], ['😜', '>:P ;P ;-P'],
  ['😅', "':) ':-) '=) ':D ':-D '=D"], ['😓', "':( ':-( '=("],
  ['😇', 'O:-) O:) O;-) O=) O:-3 O:3 0:-3 0:3 0:-) 0:) 0;^) 0;-)'],
  ['😉', ';) ;-) ;-] ;] ;D ;^) *-) *)'], ['😎', 'B-) B) B-D 8) 8-) 8-D'],
  ['😨', 'D:'], ['❤️', '<3'], ['💔', '</3'], ['😑', '-_-'], ['😐', ':| :-|'],
] as const
for (const [glyph, list] of pairs) for (const token of list.split(' ')) symbols[token] = glyph

export function emoticons(text: string) {
  return text.replace(/(?<!\S)\S{2,5}(?!\S)/gu, token => Object.hasOwn(symbols, token) ? symbols[token]! : token)
}
