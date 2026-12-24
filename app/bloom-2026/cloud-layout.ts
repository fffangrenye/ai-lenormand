// Word centres, width limits and type sizes in a 340 × 170 area.
// The screen and long PNG use the same arrangement, including long phrases.
const wine="#762C40",ink="#27241C",sage="#637364",stone="#807B6D";
const slots=[
  [170,81,133,44,wine],
  [61,58,81,30,ink],[285,69,82,30,ink],[231,23,86,30,ink],
  [42,111,75,25,sage],[132,21,81,25,sage],[130,137,81,25,sage],[240,122,80,25,sage],
  [71,154,56,17,stone],[210,155,66,17,stone],[72,15,58,17,stone],[313,116,52,17,stone]
] as const;
export function cloudLayout(words:{name:string;count:number}[]){
  return words.slice(0,slots.length).map(({name,count},i)=>{
    const [x,y,width,max,color]=slots[i];
    const size=Math.min(max,width/name.length,15+34*Math.sqrt(count/words[0].count));
    return {x,y,size,color,name,count};
  });
}
