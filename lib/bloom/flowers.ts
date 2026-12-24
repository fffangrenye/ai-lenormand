export const flowers = [
  { id:"F01", zh:"玫瑰", en:"Rose", word:"联结", meaning:"爱与羁绊", cards:[24,25,30], paper:"#F3E7E5", detail:"#B68086", accent:"#804550", ink:"#503538" },
  { id:"F02", zh:"向日葵", en:"Sunflower", word:"希望", meaning:"光明与丰盛", cards:[16,31,34], paper:"#F5EEDB", detail:"#C3A052", accent:"#8D6A2F", ink:"#51452C" },
  { id:"F03", zh:"鸢尾花", en:"Iris", word:"探寻", meaning:"智慧与答案", cards:[14,26,33], paper:"#EEEBF2", detail:"#9690B4", accent:"#686184", ink:"#413E54" },
  { id:"F04", zh:"山茶花", en:"Camellia", word:"笃定", meaning:"长久与安稳", cards:[4,5,35], paper:"#F2E6E4", detail:"#A96569", accent:"#783E49", ink:"#503336" },
  { id:"F05", zh:"勿忘我", en:"Forget-me-not", word:"珍重", meaning:"陪伴与牵挂", cards:[12,18,27], paper:"#E8EEF2", detail:"#8CA8BF", accent:"#52758F", ink:"#334F60" },
  { id:"F06", zh:"铃兰", en:"Lily of the Valley", word:"新生", meaning:"告别与新篇", cards:[8,10,17], paper:"#EBEFE5", detail:"#9DAD93", accent:"#647A60", ink:"#404E3B" },
  { id:"F07", zh:"薰衣草", en:"Lavender", word:"安宁", meaning:"宁静与自持", cards:[11,19,23], paper:"#EFEBF2", detail:"#A89AB9", accent:"#756487", ink:"#4C4058" },
  { id:"F08", zh:"梅花", en:"Plum Blossom", word:"韧性", meaning:"坚持与力量", cards:[15,21,36], paper:"#F3E8E8", detail:"#C18E9C", accent:"#925867", ink:"#513B40" },
  { id:"F09", zh:"月见草", en:"Evening Primrose", word:"感知", meaning:"未知与直觉", cards:[6,7,32], paper:"#F4EFDE", detail:"#C5B674", accent:"#8D7C44", ink:"#544C31" },
  { id:"F10", zh:"雏菊", en:"Daisy", word:"好奇", meaning:"轻盈与惊喜", cards:[2,9,13], paper:"#F5F0E5", detail:"#C7B58B", accent:"#8C7C53", ink:"#524B38" },
  { id:"F11", zh:"绣球花", en:"Hydrangea", word:"相遇", meaning:"人与人的缘分", cards:[20,28,29], paper:"#E9EBF3", detail:"#929EBA", accent:"#63728F", ink:"#3E495E" },
  { id:"F12", zh:"波斯菊", en:"Cosmos", word:"自由", meaning:"远方与可能", cards:[1,3,22], paper:"#F3EAF0", detail:"#BF96AE", accent:"#90677F", ink:"#563D50" },
];
export const flowerFor = (card:number) => flowers.find(f=>f.cards.includes(card));
export const art = (id:string) => "/bloom/"+id+".v1.webp";
