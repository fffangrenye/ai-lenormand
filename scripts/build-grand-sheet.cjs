// Bundle the existing deck into one lightweight, static contact sheet for the home dialog.
const sharp = require("sharp");
const fs = require("node:fs");
const path = require("node:path");
const deck = path.join(__dirname, "../public/cards/lenormand");
const cards = fs.readdirSync(deck).filter(f => /^\d\d-.*\.webp$/.test(f)).sort();
if (cards.length !== 36) throw Error("Expected a complete 36-card deck");
async function buildSheet(){
  const tiles = await Promise.all(cards.map(async (file, i) => ({
    input: await sharp(path.join(deck, file)).resize(100,150,{fit:"contain",background:"#fffdf8"}).png().toBuffer(),
    left: (i % 8 + (i >= 32 ? 2 : 0)) * 108,
    top: Math.floor(i / 8) * 158
  })));
  const result=await sharp({create:{width:856,height:782,channels:4,background:"#00000000"}})
    .composite(tiles).webp({quality:84}).toFile(path.join(__dirname,"../public/cards/home/grand-tableau.webp"));
  console.log(result.size);
}
buildSheet();
