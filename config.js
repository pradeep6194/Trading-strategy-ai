// Sab tunable numbers yahin. Paper-only: koi broker order nahi.
export const CFG={capital:100000,riskPct:1,maxNotionalPct:25,slipBps:5,years:4,lockboxBars:126,trainBars:252,testBars:63,paperMinTrades:30,
 gates:{minTrades:150,minT:2,minPF:1.2,maxDD:20,plateau:60,moveMult:4},
 // Universe: har din pichhle 60 din ke turnover se top `top` NSE stocks (data.js). Pool hafte mein ek baar.
 top:150,poolDays:7,poolYears:10, // baskets 10 saal ka data use karte hain
 // Portfolio: ek saath max `maxPos` positions, sab ek hi capital se.
 maxPos:5,minWeeks:20};