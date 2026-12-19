import{t as e}from"./cloud-BDLkSQ_h.js";var t=[[`nyc`,`New York`],[`london`,`London`],[`tokyo`,`Tokyo`],[`paris`,`Paris`],[`singapore`,`Singapore`],[`losangeles`,`Los Angeles`],[`chicago`,`Chicago`],[`madrid`,`Madrid`],[`berlin`,`Berlin`],[`miami`,`Miami`]];function n(e){return e.replace(/[&<>"']/g,e=>({"&":`&amp;`,"<":`&lt;`,">":`&gt;`,'"':`&quot;`,"'":`&#39;`})[e])}function r(e){if(!Number.isFinite(e)||e<=0)return`—`;let t=e/1e3;return`${Math.floor(t/60)}:${(t%60).toFixed(3).padStart(6,`0`)}`}function i(i){document.getElementById(`enter`)?.remove();let a=document.getElementById(`loading`);a&&(a.hidden=!0),document.body.classList.add(`mobile-companion-mode`);let o=document.getElementById(`mobile-companion`)??(()=>{let e=document.createElement(`div`);return e.id=`mobile-companion`,document.body.appendChild(e),e})();o.hidden=!1;let s=new e,c=new URLSearchParams(location.search),l=c.get(`party`),u=c.get(`garage`),d=s.oauthSignedInProvider?`profile`:`overview`,f=`nyc`,p=``,m={google:!1,github:!1,discord:!1},h=null,g=``,_=null,v=``,y=null,b=s.oauthSignedInProvider?`✓ Signed in with ${s.oauthSignedInProvider[0].toUpperCase()+s.oauthSignedInProvider.slice(1)}!`:``,x=!1,S=``,C=``,w=``,T=!1,E=!1,D=``,O=``,k=``,A=async()=>{if(h=null,g=``,L(),!s.available)g=`Online service offline.`,L();else{try{h=(await s.leaderboards(f,``,`dry`)).entries??[]}catch(e){g=e instanceof Error?e.message:`Could not load hotlaps.`}L()}},j=async()=>{if(_=null,v=``,L(),!s.available)v=`Online service offline.`,L();else{try{_=(await s.schedule()).events??[]}catch(e){v=e instanceof Error?e.message:`Could not load schedule.`}L()}},M=async()=>{if(s.available&&(s.authProviders().then(e=>{m=e,L()}).catch(()=>{}),s.id))try{y=await s.me(),L()}catch{}},N=()=>`
    <div class="mc-cards">
      <div class="mc-card"><span class="mc-k">01 · PHYSICS</span><b>400 Hz C++20 Sim Core</b><p>Pacejka Magic Formula tyres (MF 5.2 + 6.1/6.2 extensions) with 3-zone thermals, 3D suspension kinematics, active aero &amp; WebHID wheel force feedback.</p></div>
      <div class="mc-card"><span class="mc-k">02 · WORLD</span><b>18 Real-Scale 1:1 Cities</b><p>New York, Tokyo, London, Paris, Singapore, Chicago, Madrid, Crete Imbros Pass &amp; more — zero U-turn street circuits.</p></div>
      <div class="mc-card"><span class="mc-k">03 · ONLINE</span><b>Free Community Splits &amp; DR/SR</b><p>Glicko-2 Driver Rating, Automated Fault-Aware Safety Rating (0x Victim Shield), License Ladder (R → PRO) &amp; Global Hotlaps.</p></div>
      <div class="mc-card"><span class="mc-k">04 · STREETS</span><b>Speed-Cam Cops &amp; Street Radio</b><p>Roadside radar cameras dispatch CH-04 police scanner pursuits, GPS roadblock reroutes &amp; 5 km proximity CB radio.</p></div>
      <div class="mc-card"><span class="mc-k">05 · GARAGE</span><b>24 Cars &amp; Live Co-Op Showroom</b><p>Bodykits, engine swaps, live dyno, CS2-style live Auction House &amp; invite friends to watch you modify your car live.</p></div>
      <div class="mc-card"><span class="mc-k">06 · OPEN</span><b>Open source</b><p>The physics core and the game are Apache-2.0 on GitHub, and 100% ad-free.</p></div>
    </div>
    <div class="mc-pledge">
      <b>FREE HOBBY PROJECT · 100% AD-FREE</b>
      <p>Every car, all 18 cities, Single Player, Garage, Ranked Splits &amp; Private P2P lobbies are 100% free for everyone. Zero paywalls, zero trials, zero pay-to-win. Optional support via Patreon.</p>
    </div>`,P=()=>`<div class="mc-section">
      <div class="mc-chips">${t.map(([e,t])=>`<button class="mc-chip ${f===e?`on`:``}" data-track="${e}">${n(t)}</button>`).join(``)}</div>
      ${g?`<div class="mc-empty">${n(g)}</div>`:h===null?`<div class="mc-empty">Loading live verified times…</div>`:h.length===0?`<div class="mc-empty">No verified dry hotlaps posted on this circuit yet — set the first benchmark on desktop!</div>`:`<div class="mc-table">${h.slice(0,15).map((e,t)=>`
          <div class="mc-trow">
            <span class="mc-pos">${String(t+1).padStart(2,`0`)}</span>
            <b class="mc-drv">${n(e.username)}</b>
            <span class="mc-car">${n(e.car.replace(/_/g,` `))}</span>
            <span class="mc-time">${r(e.lap_ms)}</span>
          </div>`).join(``)}</div>`}
    </div>`,F=()=>v?`<div class="mc-section"><div class="mc-empty">${n(v)}</div></div>`:_===null?`<div class="mc-section"><div class="mc-empty">Fetching live official split schedule…</div></div>`:_.length?`<div class="mc-section mc-list">${_.map(e=>{let t=Math.max(1,Math.ceil((e.startsInSec||60)/60));return`<div class="mc-card">
        <div class="mc-row-head"><span class="mc-k">CLASS ${n(e.minLicense)}+ · ${e.laps} LAPS</span><span class="mc-mono">IN ${t} MIN</span></div>
        <b>${n(e.title)}</b>
        <p>${n(e.subtitle)} · ${e.registrants} registered · Max ${e.maxPerSplit}/split</p>
      </div>`}).join(``)}</div>`:`<div class="mc-section"><div class="mc-empty">No official splits scheduled right now.</div></div>`,I=()=>{if(!s.available)return`<div class="mc-section"><div class="mc-empty">Cloud backend is not configured on this preview build.</div></div>`;if(y&&y.email){let e=y.license??`R`,t=Math.round(y.dr??1500),r=(y.sr??2.5).toFixed(2),i=y.stats??{starts:0,wins:0,podiums:0,poles:0,incidents:0,corners:0};return`<div class="mc-section">
        <div class="mc-prof-head">
          <div><span class="mc-k">OPEN GRID DRIVER${y.totpEnabled?` · ✓ 2FA ON`:``}</span><h3>${n(y.username||y.name)}</h3><small>${n(y.email)}</small></div>
          <span class="mc-lic">CLASS ${n(e)}</span>
        </div>
        <div class="mc-stats">
          <div><span>DRIVER RATING</span><b>${t}</b><em>Grade ${n(y.drGrade??`C`)}</em></div>
          <div><span>SAFETY RATING</span><b>${r}</b><em>/ 4.99 · ${y.cleanStreak??0} clean</em></div>
          <div><span>ONLINE ACCESS</span><b>100% FREE</b><em>${y.jokersLeft??2} jokers left</em></div>
          <div><span>CAREER</span><b>${i.wins}W / ${i.podiums}P</b><em>${i.starts} starts · ${y.credits.toLocaleString()} Cr</em></div>
        </div>
        <div class="mc-actions" style="margin-top:12px">
          <button type="button" class="mc-btn" id="mc-refresh">↻ Refresh Stats</button>
          <button type="button" class="mc-btn" id="mc-logout">Sign Out</button>
        </div>
      </div>`}let e=[m.google?`<button type="button" class="mc-btn og-oauth google" data-oauth="google" ${x?`disabled`:``}>G · Continue with Google</button>`:``,m.github?`<button type="button" class="mc-btn og-oauth github" data-oauth="github" ${x?`disabled`:``}>⌥ · Continue with GitHub</button>`:``,m.discord?`<button type="button" class="mc-btn og-oauth discord" data-oauth="discord" ${x?`disabled`:``}>💬 · Continue with Discord</button>`:``].filter(Boolean).join(``);return`<div class="mc-section">
      <div class="mc-card">
        <span class="mc-k">OPEN GRID CLOUD COMPANION</span>
        <b>Check Your DR, SR &amp; License</b>
        <p>Sign in with Google, GitHub, Discord, or your Open Grid Email &amp; Password to check your live ratings, license class, and career stats on mobile.</p>
        ${e?`<div class="mc-oauth-col">${e}</div>`:``}
        <form id="mc-login-form" class="mc-form">
          <input type="email" id="mc-email" value="${n(S)}" placeholder="Email address" required autocomplete="email" />
          <input type="password" id="mc-pass" value="${n(C)}" placeholder="Password" required autocomplete="current-password" />
          ${T?`<input type="text" id="mc-totp" inputmode="numeric" maxlength="16" value="${n(w)}" placeholder="6-digit 2FA or backup code" required autocomplete="one-time-code" />`:``}
          <button type="submit" class="mc-btn primary" ${x?`disabled`:``}>${x?`Signing In…`:T?`Verify 2FA & Sign In`:`Sign In with Email`}</button>
        </form>
        <div style="margin-top:8px;display:flex;justify-content:flex-end">
          <button type="button" class="mc-escape" id="mc-forgot-toggle" style="font-size:12px">${E?`Hide password reset`:`Forgot password?`}</button>
        </div>
        ${E?`<form id="mc-reset-form" class="mc-form" style="margin-top:10px;padding-top:10px;border-top:1px solid rgba(255,255,255,.1)">
          <span class="mc-k">RESET PASSWORD</span>
          <input type="email" id="mc-reset-email" value="${n(D)}" placeholder="Account email address" required autocomplete="email" />
          <button type="button" class="mc-btn" id="mc-forgot-send" ${x?`disabled`:``}>Send Reset Code</button>
          <input type="text" id="mc-reset-code" value="${n(O)}" placeholder="Email reset or 8-char recovery code" required autocomplete="one-time-code" />
          <input type="password" id="mc-reset-pass" value="${n(k)}" placeholder="New password (8+ chars)" required autocomplete="new-password" />
          <button type="submit" class="mc-btn primary" ${x?`disabled`:``}>${x?`Resetting…`:`Reset Password & Sign In`}</button>
        </form>`:``}
        ${b?`<div class="mc-note">${n(b)}</div>`:``}
      </div>
    </div>`},L=()=>{let e=l||u?`<div class="mc-invite">
          <b>${u?`🔧 LIVE CO-OP GARAGE INVITE`:`🏁 MULTIPLAYER PARTY INVITE`} · CODE ${n((u||l||``).toUpperCase())}</b>
          <span>Tap "Play in the browser" below to join.</span>
        </div>`:``,t=d===`overview`?N():d===`hotlaps`?P():d===`schedule`?F():I();o.innerHTML=`
      <div class="mc-wrap">
        <header class="mc-top">
          <div class="mc-logo">OPEN<span>GRID</span></div>
          <span class="mc-pill">OPEN SOURCE RACING SIM</span>
        </header>

        ${e}

        <section class="mc-hero">
          <div class="mc-kicker">100% AD-FREE · NON-PROFIT · OPEN SOURCE</div>
          <h1>REALISTIC HANDLING,<br/>IN YOUR BROWSER.</h1>
          <p>Open Grid runs a 400 Hz C++ tyre simulation in the browser. Phones and tablets play a lighter build with the same physics and the same online accounts; PCs get the full build, with steering-wheel support.</p>
          <div class="mc-actions">
            <button type="button" class="mc-btn primary" id="mc-share">${p||`📋 Copy open-grid.racing`}</button>
            <a class="mc-btn" href="https://discord.gg/RhKdTvAdf" target="_blank" rel="noopener">💬 Discord</a>
            <a class="mc-btn" href="https://youtube.com/@open_grid_motorsport" target="_blank" rel="noopener">▶ YouTube</a>
            <a class="mc-btn" href="https://github.com/Konstantinos-Chatzistavrou/Open-Grid" target="_blank" rel="noopener">GitHub</a>
            <a class="mc-btn" href="https://www.patreon.com/Open_Grid" target="_blank" rel="noopener">♥ Patreon</a>
          </div>
        </section>

        <nav class="mc-tabs" role="tablist">
          <button type="button" class="${d===`overview`?`on`:``}" data-tab="overview">Overview</button>
          <button type="button" class="${d===`hotlaps`?`on`:``}" data-tab="hotlaps">Hotlaps</button>
          <button type="button" class="${d===`schedule`?`on`:``}" data-tab="schedule">Splits</button>
          <button type="button" class="${d===`profile`?`on`:``}" data-tab="profile">Profile</button>
        </nav>

        <main class="mc-main">${t}</main>

        <footer class="mc-foot">
          <p>Code Apache-2.0 · Original Assets CC BY-NC 4.0 · Zero Ads</p>
          <button type="button" class="mc-escape" id="mc-launch-anyway">Play in the browser →</button>
        </footer>
      </div>`,o.querySelectorAll(`[data-tab]`).forEach(e=>{e.onclick=()=>{let t=e.dataset.tab;t!==d&&(d=t,L(),d===`hotlaps`&&h===null&&A(),d===`schedule`&&_===null&&j(),d===`profile`&&!y&&M())}}),o.querySelectorAll(`[data-track]`).forEach(e=>{e.onclick=()=>{f=e.dataset.track||`nyc`,A()}}),o.querySelector(`#mc-share`)?.addEventListener(`click`,async()=>{let e=location.href.replace(/[?&]companion=1/g,``)||`https://open-grid.racing`;try{navigator.share?(await navigator.share({title:`Open Grid`,text:`Play Open Grid in your browser`,url:e}),p=`✓ Shared!`):(await navigator.clipboard.writeText(e),p=`✓ Link Copied!`)}catch{p=`open-grid.racing`}L(),setTimeout(()=>{p=``,L()},2500)}),o.querySelectorAll(`[data-oauth]`).forEach(e=>{e.onclick=async()=>{let t=e.dataset.oauth;if(t&&!x){x=!0,b=`Redirecting to ${t}…`,L();try{location.href=await s.startOAuth(t)}catch(e){b=e instanceof Error?e.message:`Could not start ${t} sign-in.`,x=!1,L()}}}}),o.querySelector(`#mc-email`)?.addEventListener(`input`,e=>{S=e.target.value}),o.querySelector(`#mc-pass`)?.addEventListener(`input`,e=>{C=e.target.value}),o.querySelector(`#mc-totp`)?.addEventListener(`input`,e=>{w=e.target.value}),o.querySelector(`#mc-reset-email`)?.addEventListener(`input`,e=>{D=e.target.value}),o.querySelector(`#mc-reset-code`)?.addEventListener(`input`,e=>{O=e.target.value}),o.querySelector(`#mc-reset-pass`)?.addEventListener(`input`,e=>{k=e.target.value}),o.querySelector(`#mc-login-form`)?.addEventListener(`submit`,async e=>{e.preventDefault();let t=(o.querySelector(`#mc-email`)?.value??S).trim(),n=o.querySelector(`#mc-pass`)?.value??C,r=(o.querySelector(`#mc-totp`)?.value??w).trim();if(S=t,C=n,w=r,t&&n){x=!0,b=``,L();try{let e=await s.loginEmail(t,n,T?r:void 0);e.requires2fa?(T=!0,w=``,b=`Enter the 6-digit code from your authenticator app (or an 8-char backup code).`):(y=e.profile,T=!1,C=``,w=``,E=!1,b=``)}catch(e){b=e instanceof Error?e.message:`Login failed.`}x=!1,L()}}),o.querySelector(`#mc-forgot-toggle`)?.addEventListener(`click`,()=>{E=!E,E&&!D&&S&&(D=S),b=``,L()}),o.querySelector(`#mc-forgot-send`)?.addEventListener(`click`,async()=>{let e=(o.querySelector(`#mc-reset-email`)?.value??D).trim();if(D=e,!e||x)b=`Enter your account email first.`,L();else{x=!0,b=`Requesting reset code…`,L();try{let t=await s.forgotPassword(e);b=t.message||(t.emailSent?`✓ Reset code sent! Check your email.`:`Enter a saved 8-char recovery code below.`)}catch(e){b=e instanceof Error?e.message:`Could not send reset code.`}x=!1,L()}}),o.querySelector(`#mc-reset-form`)?.addEventListener(`submit`,async e=>{e.preventDefault();let t=(o.querySelector(`#mc-reset-email`)?.value??D).trim(),n=(o.querySelector(`#mc-reset-code`)?.value??O).trim(),r=o.querySelector(`#mc-reset-pass`)?.value??k;if(D=t,O=n,k=r,t&&n&&r&&!x){x=!0,b=`Resetting password…`,L();try{y=(await s.resetPassword(t,n,r)).profile,T=!1,E=!1,C=``,O=``,k=``,b=`✓ Password reset & signed in!`}catch(e){b=e instanceof Error?e.message:`Password reset failed.`}x=!1,L()}}),o.querySelector(`#mc-refresh`)?.addEventListener(`click`,()=>{M()}),o.querySelector(`#mc-logout`)?.addEventListener(`click`,async()=>{await s.logout(),y=null,T=!1,w=``,L()}),o.querySelector(`#mc-launch-anyway`)?.addEventListener(`click`,()=>{o.hidden=!0,o.innerHTML=``,document.body.classList.remove(`mobile-companion-mode`);let e=document.getElementById(`loading`);e&&(e.hidden=!1),i()})};L(),M()}export{i as mountMobileCompanion};