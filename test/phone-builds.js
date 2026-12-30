// Shared steps for the browser tests: the same action in the build maker on a PC and on a phone, where a build has
// three tabs (Build / Stats / How it plays), its class, subclass, purpose and team in one sheet, and pieces that open
// their panel first (Change) instead of the picker.
const phone = pg => pg.evaluate(() => matchMedia('(max-width: 760px)').matches);
const wait = pg => pg.waitForTimeout(200);
async function tab(pg, k) { if (!await phone(pg)) return; await pg.click(`#builds [role=tab][data-btab=${k}]`); await wait(pg); await pg.evaluate(() => document.querySelectorAll('#builds .phd').forEach(d => d.open = true)); await wait(pg); }
async function setup(pg, o) {
  const ph = await phone(pg), at = ph ? '#modalBox' : '#builds'; if (ph) { await tab(pg, 'b'); await pg.click('#bSetup'); }
  for (const k of ['cls', 'el', 'role', 'size']) if (o[k] != null) { await pg.click(`${at} [data-${k}="${o[k]}"]`); await wait(pg); }
  if (ph) { await pg.click('#modalBox .pgo [data-close]'); await wait(pg); }
}
// open the picker of a weapon (w) or armor (a) slot
async function slot(pg, g, s) {
  await tab(pg, 'b'); const open = await pg.$(`#builds [data-open="${g}|${s}"]`);
  if (!open) await pg.$eval(`#builds [data-${g}=${s}]`, e => e.click()); else { await open.click(); await pg.waitForTimeout(500); await pg.click('#phChange'); }
  await pg.waitForSelector('#plist');
}
const edit = async pg => { await pg.locator('#builds [data-lact=edit]').first().click(); await pg.waitForTimeout(300); };
// switch views; inside a build on a phone the tab bar is away until you go back to the list
const nav = async (pg, v) => { if (await pg.evaluate(() => document.body.classList.contains('inbuild'))) { await pg.click('#bMenu'); await wait(pg); } await pg.click(`nav.views [data-view=${v}]`); };
// an action of the open build: a button on a PC, a line in the header's menu on a phone
async function act(pg, k) { if (!await phone(pg)) return pg.click({ share: '#bShare', dup: '#bDup', ren: '#bRen' }[k]); await pg.click('#hMore'); await pg.click(`#modalBox [data-pm=${k}]`); }
module.exports = { nav, act, phone, tab, setup, slot, edit };
