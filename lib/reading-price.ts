export const grandPrice = { trial: 2, regular: 3 } as const;
export const grandPriceLabel = `测试期限定 ${grandPrice.trial} 花瓣 · 正式 ${grandPrice.regular} 花瓣`;
export const readingPrice = (spread: string) => spread === "grand_tableau" ? grandPrice.trial : 1;
