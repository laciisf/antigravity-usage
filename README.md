# Antigravity Usage Monitor

Önálló, külső plugin-keretrendszer (BetterGravity / VS Code API) nélküli, egy kattintással telepíthető és eltávolítható AI kvóta monitor a standalone **Google Antigravity** desktop alkalmazáshoz.

A `View Usage` felugró aljára egy natív kék **More** gombot injektál, amely egy Settings-stílusú, sötét liquid-glass elemző dashboardot nyit meg.

## Főbb funkciók

- **Weekly Pacing („Kitart-e a hét végéig?”):** `Q_left - T_left` pacing delta jelvény (`safe` / `watch` / `burn`), napi égetési ütem, várható kifogyási időpont és biztonságos napi keret (`% / nap`).
- **5 órás & heti „Elvesző keret” figyelő:** Automatikus tipp, ha a resethez közel sok szabad kvótád maradt.
- **Pool Balancer:** Összehasonlítja a `Gemini Models` és `Claude & GPT` kosarakat, és váltási javaslatot ad nagy eltérés esetén.
- **Inline SVG Burn-down grafikon:** Ideális egyenletes vonal, valós mért görbe és előrejelzés külső chart library nélkül.
- **Modellek, Gondolkodási mód (`Low`/`Medium`/`High`) & `Turbo` bontás:** Kérésszám, becsült `%`-fogyasztás és költségszorzók.
- **Top Projektek & Beszélgetések:** Top 5 projekt és beszélgetés becsült kvótafelhasználás szerint.
- **Helyi adattár & Export:** 90 napos gördülő ablak `localStorage`-ban, JSON / CSV letöltés és 2-kattintásos nullázás.

## Telepítés (1 kattintás)

1. Töltsd le a legfrissebb `antigravity-usage-v*-win.zip` csomagot a **Releases** oldalról, és csomagold ki.
2. Kattints duplán az **`Install.cmd`** fájlra.
   - A telepítő automatikusan megkeresi az Antigravity mappáját, az első futtatáskor eredeti `app.asar.bak` biztonsági mentést készít, és beilleszti a modult (Node.js sem szükséges a telepítéshez).
3. Indítsd el a Google Antigravity alkalmazást, nyisd meg a **View Usage** ablakot, és kattints alul a kék **More** gombra.

## Antigravity frissítés után

Ha a Google Antigravity új verzióra frissül, a saját `app.asar` fájlját felülírja. Egyszerűen futtasd újra az **`Install.cmd`** fájlt — a telepítő tiszta, idempotens frissítést végez.

## Eltávolítás

Kattints duplán az **`Uninstall.cmd`** fájlra. Az eredeti `app.asar.bak` maradéktalanul visszaáll, a bemásolt bundle pedig törlődik.

## Fejlesztés / Build

```bash
npm run build
```

A build elkészíti a `dist/antigravity-usage.bundle.js` fájlt és a `release/antigravity-usage-v<verzió>-win.zip` kiadási csomagot.
