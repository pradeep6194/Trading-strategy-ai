// SIRF TEST: ghadi ko aaj (IST) 14:00 par rakho. Nakli (FLOW_MOCK) data "abhi tak ki candles" banata hai, isliye raat 12 se subah market khulne tak
// khaali hota tha aur wahi test GitHub par kabhi pass, kabhi fail hota. Import flow.js se PEHLE karo.
const D = Date, ist = (t) => new D(t + 330 * 60e3).toISOString().slice(0, 10), t0 = D.now(), off = D.parse(ist(t0) + 'T14:00:00+05:30') - t0;
globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + off); } static now() { return D.now() + off; } };
