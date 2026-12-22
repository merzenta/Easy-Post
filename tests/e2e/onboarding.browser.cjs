// Run with node --test tests/e2e/onboarding.browser.cjs. No Next server or external requests.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('esbuild');
const { chromium } = require('playwright');

async function bundle() {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      loader: 'tsx',
      contents: `
        import { createRoot } from 'react-dom/client';
        import '@wix/design-system/styles.global.css';
        import { AppProviders } from './src/app/utils/client-providers';
        import { OnboardingGate } from './src/app/dashboard/parts/onboarding/OnboardingGate';
        createRoot(document.querySelector('main')).render(<AppProviders><OnboardingGate instance="fixture"/></AppProviders>);
      `,
    },
    bundle: true,
    write: false,
    outdir: 'memory',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'error',
    loader: { '.png': 'dataurl', '.woff2': 'empty', '.woff': 'empty', '.svg': 'dataurl', '.ttf': 'empty' },
    plugins: [
      {
        name: 'synthetic-onboarding',
        setup(builder) {
          builder.onResolve({ filter: /\/(actions\/onboarding|ShippingRatesPageContent)$/ }, (args) => ({
            path: args.path,
            namespace: 'fixture',
          }));
          builder.onLoad({ filter: /.*/, namespace: 'fixture' }, ({ path }) => ({
            contents: path.endsWith('ShippingRatesPageContent')
              ? 'export const ShippingRatesPageContent=()=>"Orders dashboard";'
              : `
            let progress=JSON.parse(sessionStorage.getItem('progress'));
            const defaults={environment:'TEST',merchantLocation:{country:'US'},enabledCarriers:['UPS'],defaultLabelFormat:'PDF',
              defaultItemWeightOz:16,fallbackRate:10,handlingFeeType:'NONE',handlingFeeValue:0,freeShippingThreshold:null};
            export function getOnboardingProgressAction(){
              if(sessionStorage.getItem('denied'))return {success:false,error:{code:'FORBIDDEN'}};
              const entry=progress?.status==='DEFERRED'?'resume':progress?.status==='COMPLETED'?'dashboard':'wizard';
              return {success:true,data:{progress,defaults,entry,testMode:progress?.verifiedEnvironment==='TEST'}};
            }
            function save(version,patch){
              if(version!==(progress?.version??0))return {success:false,error:{code:'CONFLICT'}};
              progress={...progress,...patch,version:version+1};
              sessionStorage.setItem('progress',JSON.stringify(progress));
              return {success:true,data:progress};
            }
            export const startOnboardingAction=()=>save(0,{status:'IN_PROGRESS',currentStep:'connection',draft:{}});
            export const setOnboardingDeferredAction=(_,v,d)=>save(v,{status:d?'DEFERRED':'IN_PROGRESS'});
            export const saveOnboardingDraftAction=(_,i)=>save(i.expectedVersion,{draft:{...progress.draft,...i.patch}});
            export const verifyOnboardingConnectionAction=(_,i)=>i.apiKey==='synthetic-pass'?
              save(i.expectedVersion,{verifiedEnvironment:i.environment,verifiedKeyLength:i.apiKey.length,
                connectionVerifiedAt:new Date().toISOString()}):
              {success:false,error:{code:'INVALID_CREDENTIALS'}};
            export const advanceOnboardingAction=(_,i)=>save(i.expectedVersion,{currentStep:i.toStep});
            export const completeOnboardingAction=(_,v)=>save(v,{status:'COMPLETED',draft:{}});
          `,
          }));
        },
      },
    ],
  });
  return result.outputFiles;
}

test('merchant can verify, autosave, reload, defer, resume and finish setup', async () => {
  const files = await bundle();
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/*', (route) =>
      route.request().url() === 'https://fixture.invalid/dashboard'
        ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><main></main>' })
        : route.abort(),
    );
    async function open() {
      await page.goto('https://fixture.invalid/dashboard');
      await page.addStyleTag({ content: files.find((f) => f.path.endsWith('.css')).text });
      await page.addScriptTag({ content: files.find((f) => f.path.endsWith('.js')).text });
      assert.deepEqual(errors, []);
    }
    const button = (name) => page.getByRole('button', { name, exact: true });
    await open();
    await button('Get started').click();
    const key = page.getByLabel(/API key from/);
    await key.fill('synthetic-fail');
    await button('Verify connection').click();
    await page.getByText(/Check the key/).waitFor();
    assert.equal(await button('Continue').isDisabled(), true);
    await key.fill('synthetic-pass');
    await button('Verify connection').click();
    await page.getByText('Connected to EasyPost').waitFor();
    assert.equal(await key.inputValue(), '');
    const mask = 'EZT'.padEnd('synthetic-pass'.length, '*');
    assert.equal(await key.getAttribute('placeholder'), mask);
    await open();
    assert.equal(await key.getAttribute('placeholder'), mask);
    await button('Continue').click();
    await page.getByLabel('Company').fill('Fixture store');
    await page.getByText('All changes saved').waitFor();
    await open();
    assert.equal(await page.getByLabel('Company').inputValue(), 'Fixture store');
    await button('Save and exit').click();
    await button('Resume setup').click();
    await button('Continue').click();
    await page.locator('[aria-invalid=true]').first().waitFor();
    for (const [label, value] of Object.entries({
      'Street address': '123 Example',
      City: 'Austin',
      'State or province': 'TX',
      'Postal code': '78701',
      Phone: 'invalid',
    })) {
      await page.getByLabel(label).fill(value);
    }
    await button('Continue').click();
    await page.getByText(/7 to 15 digits/).waitFor();
    await page.getByLabel(/Phone/).fill('+1 (555) 555-0100');
    for (const width of [320, 375, 768, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow at ' + width);
    }
    await button('Continue').click();
    await button('Use defaults').click();
    await button('Finish setup').click();
    await page.getByText(/Test mode is active/).waitFor();
    await button('Go to dashboard').click();
    await page.getByText('Orders dashboard').waitFor();
    await open();
    await page.getByText('Orders dashboard').waitFor();
    await page.getByText(/Test mode is active/).waitFor();
    await page.evaluate(() => sessionStorage.setItem('denied', 'true'));
    await open();
    await page.getByText(/does not have access to shipping setup/).waitFor();
    assert.equal(await button('Open dashboard').count(), 0);
    assert.equal(await page.getByText('Orders dashboard').count(), 0);
    await page.evaluate(() => sessionStorage.removeItem('denied'));
    await button('Retry').click();
    await page.getByText('Orders dashboard').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
