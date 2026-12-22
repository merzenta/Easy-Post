'use client';
import { useState, useRef, useEffect } from 'react';
import { Button } from '@wix/design-system';
import type { useOnboarding } from '@/app/client-hooks/onboarding';
import type { OnboardingDraft, OnboardingStep } from '@/app/types/onboarding.model';
import { validateOnboardingOrigin, validateOnboardingPreferences } from '@/app/utils/onboarding-validation';
import { Icon, PageHeader } from '../PageHeader';
import styles from './onboarding.module.css';

type Api = ReturnType<typeof useOnboarding>;
const steps: OnboardingStep[] = ['welcome', 'connection', 'origin', 'preferences', 'review'];
const titles = ['Welcome', 'Connect EasyPost', 'Ship-from address', 'Preferences', 'Review'];
const shortTitles = ['Welcome', 'Connect EasyPost', 'Ship-from address', 'Preferences', 'Review'];
const fields = {
  name: 'Contact name',
  company: 'Company',
  street1: 'Street address',
  street2: 'Apartment or suite (optional)',
  city: 'City',
  state: 'State or province',
  zip: 'Postal code',
  country: 'Country code',
  phone: 'Phone',
  email: 'Email (optional)',
};
const placeholders: Partial<Record<keyof typeof fields, string>> = {
  name: 'John Doe',
  company: 'EasyPost',
  street1: '417 Montgomery St',
  street2: 'Floor 5',
  city: 'San Francisco',
  state: 'CA',
  zip: '94104',
  phone: '(415) 123-4567',
  email: 'shipping@yourstore.com',
};
const messages: Record<string, string> = {
  CONFLICT: 'Setup changed elsewhere. Reload to see the latest version.',
  INVALID_CREDENTIALS: 'Check the key and selected mode.',
  CONNECTION_TIMEOUT: 'Verification timed out. Try again.',
  UNAUTHENTICATED: 'Reopen the app in Wix to refresh your session.',
  VALIDATION_ERROR: 'Check the required fields.',
};

export function OnboardingWizard({
  api,
  state,
  onChangePlan,
}: {
  api: Api;
  state: NonNullable<Api['progress']['data']>;
  onChangePlan?: () => void;
}) {
  const p = state.progress;
  const step = p?.currentStep ?? 'welcome';
  const index = steps.indexOf(step);
  const defaults = state.defaults ?? {};
  const [draft, setDraft] = useState<OnboardingDraft>({
    ...defaults,
    ...p?.draft,
    merchantLocation: { ...defaults.merchantLocation, ...p?.draft.merchantLocation },
  });
  const [secret, setSecret] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const pending = useRef<OnboardingDraft>();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const active = useRef<Promise<void>>();
  useEffect(() => {
    heading.current?.focus();
    function warn(e: BeforeUnloadEvent) {
      if (pending.current || active.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    }
    window.addEventListener('beforeunload', warn);
    return () => {
      clearTimeout(timer.current);
      window.removeEventListener('beforeunload', warn);
    };
  }, []);
  function report(e: unknown) {
    const code = e instanceof Error ? e.message : '';
    setErrorCode(code);
    setError(messages[code] ?? 'Could not save your changes. Try again.');
  }
  async function flush() {
    clearTimeout(timer.current);
    while (active.current) await active.current;
    const patch = pending.current;
    if (!patch) return;
    const task = api.save(patch);
    active.current = task;
    try {
      await task;
      if (pending.current === patch) {
        pending.current = undefined;
        setSaving('All changes saved');
        setError('');
      }
    } catch (e) {
      setSaving('Save failed');
      throw e;
    } finally {
      if (active.current === task) active.current = undefined;
    }
  }
  function change(patch: OnboardingDraft) {
    setDraft({ ...draft, ...patch });
    setErrors({});
    setError('');
    setErrorCode('');
    pending.current = { ...pending.current, ...patch };
    setSaving('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch(report), 700);
  }
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setErrorCode('');
    try {
      await flush();
      await work();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  function connectionError() {
    if (!['INVALID_CREDENTIALS', 'CONNECTION_TIMEOUT'].includes(errorCode)) return error;
    const keyEnvironment = secret.startsWith('EZTK') ? 'TEST' : secret.startsWith('EZAK') ? 'PRODUCTION' : '';
    if (keyEnvironment && keyEnvironment !== environment) {
      return `Check the key and selected mode. This is a ${keyEnvironment.toLowerCase()} key (${keyEnvironment === 'TEST' ? 'EZTK' : 'EZAK'}), but ${environment === 'TEST' ? 'Test' : 'Production'} is selected.`;
    }
    return errorCode === 'INVALID_CREDENTIALS'
      ? 'Check the key and selected mode.'
      : 'Verification timed out. Try again.';
  }
  async function deferSetup() {
    await run(async () => {
      await api.defer(true);
    });
  }
  const address = draft.merchantLocation ?? {};
  const environment = draft.environment ?? 'TEST';
  const verified = !!p?.connectionVerifiedAt && p.verifiedEnvironment === environment && !secret;
  const hasSavedKey = state.hasKey && state.defaults?.environment === environment;
  const keyLength = verified ? p.verifiedKeyLength : hasSavedKey ? state.savedKeyLength : 0;
  const maskedKey = (environment === 'TEST' ? 'EZT' : 'EZA').padEnd(keyLength || 8, '*');
  function preferences(source: OnboardingDraft) {
    const {
      enabledCarriers,
      defaultLabelFormat,
      defaultItemWeightOz,
      fallbackRate,
      handlingFeeType,
      handlingFeeValue,
      freeShippingThreshold,
    } = source;
    return {
      enabledCarriers,
      defaultLabelFormat,
      defaultItemWeightOz,
      fallbackRate,
      handlingFeeType,
      handlingFeeValue,
      freeShippingThreshold,
    };
  }
  function next() {
    const issues: Record<string, string> =
      step === 'origin'
        ? validateOnboardingOrigin(address)
        : step === 'preferences'
          ? validateOnboardingPreferences(draft)
          : {};
    setErrors(issues);
    if (Object.keys(issues).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
      return;
    }
    void run(async () => {
      if (!p) return api.start();
      if (step === 'origin')
        await api.save({ merchantLocation: { ...address, country: address.country?.trim().toUpperCase() } });
      if (step === 'preferences') await api.save(preferences(draft));
      if (step === 'review') return api.finish();
      return api.move(steps[index + 1], 'NEXT');
    });
  }
  function renderOriginFields(keys: (keyof typeof fields)[]) {
    return (
      <div className={styles.grid}>
        {keys.map((k) => (
          <label key={k}>
            {fields[k]}
            {k === 'country' ? (
              <select
                aria-invalid={!!errors[k]}
                value={address[k] ?? 'US'}
                onChange={(e) => change({ merchantLocation: { ...address, country: e.target.value } })}
              >
                <option value='US'>United States (US)</option>
                <option value='CA'>Canada (CA)</option>
                <option value='AU'>Australia (AU)</option>
                <option value='GB'>United Kingdom (GB)</option>
              </select>
            ) : (
              <input
                maxLength={254}
                aria-invalid={!!errors[k]}
                value={address[k] ?? ''}
                placeholder={placeholders[k]}
                onChange={(e) => change({ merchantLocation: { ...address, [k]: e.target.value } })}
              />
            )}
            {errors[k] && <small className={styles.errorText}>{errors[k]}</small>}
          </label>
        ))}
      </div>
    );
  }
  const notice = (
    <>
      {saving !== 'Save failed' && (error || Object.keys(errors).length > 0) && (
        <div className={styles.errorSummary} role='alert'>
          <strong>
            {step === 'connection' && errorCode
              ? 'Couldn’t verify this key'
              : Object.keys(errors).length
                ? step === 'origin'
                  ? `Fix ${new Set(Object.keys(errors).map((k) => (k === 'zip' ? 'state' : k))).size} issues to continue`
                  : 'Select a carrier to continue'
                : 'We couldn’t save your changes.'}
          </strong>
          <span>
            {step === 'connection' && errorCode
              ? connectionError()
              : error ||
                (step === 'origin'
                  ? 'Add a contact name or company, a valid phone number, and a state and postal code.'
                  : step === 'preferences'
                    ? 'Shoppers only see rates from carriers you select.'
                    : 'Correct the required information below, then continue.')}
          </span>
        </div>
      )}
    </>
  );
  return (
    <main className={styles.shell}>
      <div className={styles.scrollArea}>
        <PageHeader />
        <div className={styles.progressHeader} aria-current='step'>
          <span>
            Step {index + 1} of 5 <small>{titles[index]}</small>
          </span>
          <progress aria-label='Shipping setup' max={5} value={index + 1} />
        </div>
        <div className={styles.setupLayout}>
          <aside className={styles.stepsCard} aria-label='Shipping setup steps'>
            <strong>Shipping setup</strong>
            <small>Step {index + 1} of 5</small>
            {shortTitles.map((title, stepIndex) => (
              <div key={title} className={stepIndex === index ? styles.currentStep : styles.step}>
                <span className={styles.stepNumber} data-complete={stepIndex < index}>
                  {stepIndex < index ? <Icon name='Check' /> : stepIndex + 1}
                </span>
                <span>
                  <b>{title}</b>
                  <small>
                    {stepIndex === 0
                      ? 'What you need'
                      : stepIndex === 1
                        ? 'API key and mode'
                        : stepIndex === 2
                          ? 'Origin for carrier rates'
                          : stepIndex === 3
                            ? 'Carriers, labels, pricing'
                            : 'Confirm and finish'}
                  </small>
                </span>
              </div>
            ))}
          </aside>
          <div className={styles.stepCard}>
            <div className={styles.content}>
              <span className={styles.stepEyebrow}>STEP {index + 1} OF 5</span>
              <h2 tabIndex={-1} ref={heading}>
                {index === 4 ? 'Review and finish' : index ? titles[index] : 'Welcome to EasyPost for Wix'}
              </h2>
              <div className={styles.intro}>
                {
                  [
                    'Connect your account to offer carrier rates at checkout, print labels, fulfill orders and track shipments.',
                    'Add the API key from your EasyPost dashboard. We verify it before saving.',
                    'This address is the origin for carrier rates and appears on your labels.',
                    'Choose which carriers to offer and how labels and pricing work. You can keep the defaults.',
                    'Check your setup. Completing it saves these settings and opens your dashboard.',
                  ][index]
                }
              </div>
              {step === 'welcome' && (
                <div className={styles.welcomeContent}>
                  <strong>What you can do</strong>
                  <div className={styles.featureGrid}>
                    <section>
                      <Icon name='FeatureIcon' />
                      <b>Offer carrier rates at checkout</b>
                      <span>Show live USPS, FedEx, UPS, and DHL rates to shoppers.</span>
                    </section>
                    <section>
                      <Icon name='FeatureIcon1' />
                      <b>Print labels</b>
                      <span>Buy postage and print labels for Wix orders.</span>
                    </section>
                    <section>
                      <Icon name='FeatureIcon2' />
                      <b>Fulfill orders</b>
                      <span>Create shipments straight from your order list.</span>
                    </section>
                    <section>
                      <Icon name='FeatureIcon3' />
                      <b>Track shipments</b>
                      <span>Follow delivery status for every label you buy.</span>
                    </section>
                  </div>
                  <aside className={styles.beforeStart}>
                    <strong>Have your EasyPost API key and ship-from address ready.</strong>
                    <span>
                      <b>EasyPost API key</b> · Found in your EasyPost dashboard. Test keys start with EZTK.
                    </span>
                    <span>
                      <b>Ship-from address</b> · Used as the origin for carrier rates and labels.
                    </span>
                    <small>See Plans &amp; billing for your current allowance.</small>
                  </aside>
                </div>
              )}
              {step !== 'connection' && notice}
              <fieldset disabled={busy}>
                {step === 'connection' && (
                  <>
                    <strong>Environment</strong>
                    <div className={styles.mode}>
                      {(['TEST', 'PRODUCTION'] as const).map((mode) => (
                        <button
                          aria-pressed={mode === environment}
                          key={mode}
                          onClick={() => {
                            if (mode !== environment) {
                              setSecret('');
                              change({ environment: mode });
                            }
                          }}
                        >
                          {mode === 'TEST' ? 'Test' : 'Production'}
                        </button>
                      ))}
                    </div>
                    <div className={styles.keyRow}>
                      <div className={styles.keyField}>
                        <label htmlFor='access-key'>API key from your EasyPost dashboard</label>
                        <input
                          id='access-key'
                          autoComplete='off'
                          aria-label='API key from your EasyPost dashboard'
                          type={show ? 'text' : 'password'}
                          value={secret}
                          placeholder={verified || hasSavedKey ? maskedKey : ''}
                          aria-invalid={!!errorCode && saving !== 'Save failed'}
                          onChange={(e) => {
                            setSecret(e.target.value);
                            setError('');
                            setErrorCode('');
                          }}
                        />
                        <button
                          className={styles.eye}
                          aria-label={show ? 'Hide key' : 'Show key'}
                          onClick={() => setShow(!show)}
                        >
                          <Icon name='Eye' />
                        </button>
                      </div>
                      <Button
                        disabled={busy || (!secret && !hasSavedKey)}
                        onClick={() =>
                          void run(async () => {
                            await api.verify(environment, secret);
                            setSecret('');
                            setShow(false);
                          })
                        }
                      >
                        Verify connection
                      </Button>
                    </div>
                    <small>Test keys start with EZTK. Production keys start with EZAK.</small>
                    {verified && (
                      <div className={styles.successNote} role='status'>
                        <strong>Connected to EasyPost</strong>
                        <span>
                          {environment === 'TEST'
                            ? 'Test key verified. You can fetch test rates and print test labels.'
                            : 'Production key verified.'}
                        </span>
                      </div>
                    )}
                  </>
                )}
                {step === 'origin' && (
                  <>
                    <div className={styles.formGroup}>
                      <strong>Sender</strong>
                      <small>Enter a contact name, a company, or both.</small>
                      {renderOriginFields(['name', 'company', 'phone', 'email'])}
                    </div>
                    <div className={styles.formGroup}>
                      <strong>Address</strong>
                      <small>State and postal code are required for US and Canadian addresses.</small>
                      {renderOriginFields(['street1', 'street2', 'city', 'state', 'zip', 'country'])}
                    </div>
                  </>
                )}
                {step === 'preferences' && (
                  <>
                    <div className={styles.formGroup}>
                      <strong>Carriers</strong>
                      <small>Rates from unselected carriers are filtered out. Select at least one.</small>
                      <div className={styles.row}>
                        {['USPS', 'FedEx', 'UPS', 'DHL'].map((c) => (
                          <label key={c}>
                            <input
                              type='checkbox'
                              aria-invalid={!!errors.enabledCarriers}
                              checked={draft.enabledCarriers?.includes(c) ?? false}
                              onChange={(e) =>
                                change({
                                  enabledCarriers: e.target.checked
                                    ? [...(draft.enabledCarriers ?? []), c]
                                    : draft.enabledCarriers?.filter((x) => x !== c),
                                })
                              }
                            />
                            {c}
                          </label>
                        ))}
                      </div>
                      {errors.enabledCarriers && (
                        <small className={styles.errorText}>{'Select at least one carrier.'}</small>
                      )}
                    </div>
                    <div className={styles.formGroup}>
                      <strong>Labels</strong>
                      <div className={styles.grid}>
                        <label>
                          Label format
                          <select
                            value={draft.defaultLabelFormat}
                            onChange={(e) =>
                              change({ defaultLabelFormat: e.target.value as OnboardingDraft['defaultLabelFormat'] })
                            }
                          >
                            {['PDF', 'PNG', 'ZPL', 'EPL2'].map((f) => (
                              <option key={f}>{f}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Item weight (oz)
                          <input
                            type='number'
                            min='0'
                            step='any'
                            aria-invalid={!!errors.defaultItemWeightOz}
                            value={draft.defaultItemWeightOz ?? ''}
                            onChange={(e) =>
                              change({
                                defaultItemWeightOz: e.target.value === '' ? undefined : Number(e.target.value),
                              })
                            }
                          />
                          {errors.defaultItemWeightOz && (
                            <small className={styles.errorText}>{errors.defaultItemWeightOz}</small>
                          )}
                        </label>
                      </div>
                    </div>
                    <div className={styles.formGroup}>
                      <strong>Pricing</strong>
                      <div className={styles.grid}>
                        <label>
                          Handling fee type
                          <select
                            value={draft.handlingFeeType}
                            onChange={(e) =>
                              change({ handlingFeeType: e.target.value as OnboardingDraft['handlingFeeType'] })
                            }
                          >
                            {[
                              ['NONE', 'None'],
                              ['FLAT', 'Flat'],
                              ['PERCENTAGE', 'Percentage'],
                            ].map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Handling fee
                          <input
                            type='number'
                            min='0'
                            step='any'
                            value={draft.handlingFeeValue ?? ''}
                            onChange={(e) =>
                              change({ handlingFeeValue: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                          />
                        </label>
                        <label>
                          Free shipping threshold (optional)
                          <input
                            type='number'
                            min='0'
                            step='any'
                            value={draft.freeShippingThreshold ?? ''}
                            onChange={(e) =>
                              change({ freeShippingThreshold: e.target.value === '' ? null : Number(e.target.value) })
                            }
                          />
                        </label>
                        <label>
                          Fallback rate
                          <input
                            type='number'
                            min='0'
                            step='any'
                            aria-invalid={!!errors.fallbackRate}
                            value={draft.fallbackRate ?? ''}
                            onChange={(e) =>
                              change({ fallbackRate: e.target.value === '' ? undefined : Number(e.target.value) })
                            }
                          />
                          {errors.fallbackRate && <small className={styles.errorText}>{errors.fallbackRate}</small>}
                        </label>
                      </div>
                    </div>
                    <p>Applied to rates shown at checkout.</p>
                    <small>Checkout uses the fallback rate when carrier rates are unavailable.</small>
                    <div className={styles.packageNote}>
                      Four package presets are added automatically: small, medium, and large box, plus a flat-rate
                      envelope. Edit them later in Carrier &amp; API settings.
                    </div>
                    <Button
                      disabled={busy}
                      priority='secondary'
                      onClick={() => {
                        pending.current = preferences(defaults);
                        void run(() => api.move('review', 'USE_DEFAULTS'));
                      }}
                    >
                      Use defaults
                    </Button>
                  </>
                )}
                {step === 'review' && (
                  <>
                    {[
                      {
                        title: 'Connection',
                        value: `Environment  ${environment === 'TEST' ? 'Test' : 'Production'}     API key  ${maskedKey}     Verified`,
                        step: 1,
                      },
                      {
                        title: 'Ship-from address',
                        value: `Sender  ${[address.name, address.company].filter(Boolean).join(' · ') || 'Not entered'}\nAddress  ${[address.street1, address.street2, address.city, address.state, address.zip, address.country].filter(Boolean).join(', ') || 'No address entered'}\nPhone  ${address.phone ?? ''}`,
                        step: 2,
                      },
                      {
                        title: 'Preferences',
                        value: `Carriers  ${draft.enabledCarriers?.join(', ') || 'No carriers selected'}\nLabel format  ${draft.defaultLabelFormat}\nItem weight  ${draft.defaultItemWeightOz} oz\nHandling fee  ${draft.handlingFeeType === 'NONE' ? 'None' : `$${draft.handlingFeeValue}`}\nFree shipping threshold  ${draft.freeShippingThreshold ?? 'Off'}\nFallback rate  $${Number(draft.fallbackRate ?? 0).toFixed(2)}`,
                        step: 3,
                      },
                      { title: 'Plan', value: 'Check current plan and allowance', step: 4 },
                    ].map((summary) => (
                      <section className={styles.reviewSection} key={summary.title}>
                        <div>
                          <h3>{summary.title}</h3>
                          <p>{summary.value}</p>
                        </div>
                        {summary.step === 4 ? (
                          <Button priority='secondary' onClick={onChangePlan}>
                            Change
                          </Button>
                        ) : (
                          <Button
                            disabled={busy}
                            priority='secondary'
                            onClick={() => void run(() => api.move(steps[summary.step], 'EDIT'))}
                          >
                            Edit
                          </Button>
                        )}
                      </section>
                    ))}
                  </>
                )}
              </fieldset>
              {step === 'connection' && notice}
            </div>
            <footer className={styles.footer}>
              <div className={styles.footerMeta}>
                {index > 0 && (
                  <span className={styles.saveStatus} role='status' data-failed={saving === 'Save failed'}>
                    {!busy && (!saving || saving === 'All changes saved') && <Icon name='Check' />}
                    {busy ? 'Please wait…' : saving || 'All changes saved'}
                    {saving === 'Save failed' && (
                      <button disabled={busy} onClick={() => void flush().catch(report)}>
                        <Icon name='RefreshCw' />
                        Retry
                      </button>
                    )}
                  </span>
                )}
                <button className={styles.deferButton} disabled={busy} onClick={() => void deferSetup()}>
                  Set up later
                </button>
              </div>
              <div className={styles.footerActions}>
                {index > 0 && (
                  <Button
                    disabled={busy}
                    priority='secondary'
                    onClick={() => void run(() => api.move(steps[index - 1], 'PREVIOUS'))}
                  >
                    Back
                  </Button>
                )}
                <Button disabled={busy || (step === 'connection' && !verified)} onClick={next}>
                  {index === 0 ? 'Get started' : index === 4 ? 'Complete setup' : 'Continue'}
                </Button>
              </div>
            </footer>
          </div>
        </div>
      </div>
    </main>
  );
}
