import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { measuredNetRatio } from '../lib/payslip';
import { YearEndFormSection } from './YearEndForm';
import { yen } from '../lib/format';
import { SIDE_INCOME_THRESHOLD, TEMPORARY_INCOME_DEDUCTION, estimateTax } from '../lib/tax';

export function TaxPage({ month }: { month: string }) {
  const { data, updateSettings } = useStore();
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const s = data.settings.tax;
  const t = useMemo(() => estimateTax(data.transactions, year, s), [data.transactions, year, s]);
  const setTax = (patch: Partial<typeof s>) => updateSettings({ tax: { ...s, ...patch } });

  const progress = Math.min(100, (t.otherIncomeTotal / SIDE_INCOME_THRESHOLD) * 100);

  return (
    <div className="page">
      <div className="month-picker">
        <button type="button" className="icon-btn" onClick={() => setYear(year - 1)} aria-label="前の年">‹</button>
        <strong>{year}年の税金（年間の概算）</strong>
        <button type="button" className="icon-btn" onClick={() => setYear(year + 1)} aria-label="次の年">›</button>
      </div>

      <section className={`card hero ${t.taxOccurred ? (t.filingExempt ? 'warn-soft' : 'warn') : ''}`}>
        <span className="muted">副業・競馬によって発生する税金</span>
        <strong className="hero-num">{t.taxOccurred ? `約 ${yen(t.total)}` : '発生していません'}</strong>
        {t.taxOccurred && (
          <div className="stats">
            <div className="stat"><span className="stat-label">所得税（復興税込み）</span><strong>{yen(t.incomeTax)}</strong></div>
            <div className="stat"><span className="stat-label">住民税（10%）</span><strong>{yen(t.residentTax)}</strong></div>
          </div>
        )}
        {t.sideWithheld > 0 && !t.filingExempt && (
          <div className="flow">
            <div className="flow-row"><span>所得税の見込み</span><strong>{yen(t.incomeTax)}</strong></div>
            <div className="flow-row"><span>副業で源泉徴収済み</span><strong>−{yen(t.sideWithheld)}</strong></div>
            <div className="flow-row total">
              <span>{t.incomeTaxBalance >= 0 ? '確定申告で納める所得税' : '確定申告で戻ってくる所得税'}</span>
              <strong className={t.incomeTaxBalance >= 0 ? 'minus' : 'plus'}>約 {yen(Math.abs(t.incomeTaxBalance))}</strong>
            </div>
            <small className="muted">住民税は源泉徴収されないので、上の住民税は別に納めます</small>
          </div>
        )}
        {t.refundIfFiling > 0 && (
          <p className="hint">
            副業の報酬から源泉徴収された所得税が {yen(t.sideWithheld)} あります。所得税の確定申告は不要ですが、申告すると約 {yen(t.refundIfFiling)} 戻ってくる可能性があります。
          </p>
        )}
        {s.salaried && (
          <>
            <div className="bar threshold"><i style={{ width: `${progress}%` }} className={progress >= 100 ? 'over' : ''} /></div>
            <small>
              給与以外の所得 {yen(t.otherIncomeTotal)} ／ 申告ライン {yen(SIDE_INCOME_THRESHOLD)}
              {t.filingExempt ? `（あと${yen(t.remainingToThreshold)}で所得税が発生）` : '（超過：確定申告が必要）'}
            </small>
          </>
        )}
      </section>

      <YearEndFormSection year={year} />

      <section className="card">
        <h3>副業（雑所得）</h3>
        <table className="table">
          <tbody>
            <tr><td>副業の収入（額面）</td><td className="num">{yen(t.sideRevenue)}</td></tr>
            <tr><td>副業の経費</td><td className="num">-{yen(t.sideExpenses)}</td></tr>
            <tr className="total"><td>所得</td><td className="num">{yen(t.sideIncome)}</td></tr>
            {t.sideWithheld > 0 && <tr><td>源泉徴収された所得税</td><td className="num">{yen(t.sideWithheld)}</td></tr>}
          </tbody>
        </table>
        <p className="muted small">
          収入の種類を「副業」にした収入と、「副業の経費」にチェックした支出から計算します。
          収入に「源泉徴収を入れる」で報酬額（額面）と源泉徴収額を入れると、額面で計算し、源泉徴収済みの額を差し引きます。
        </p>
      </section>

      <PayrollSection year={year} />

      <section className="card">
        <h3>競馬（一時所得）</h3>
        <table className="table">
          <tbody>
            <tr><td>払戻の合計</td><td className="num">{yen(t.keibaPayout)}</td></tr>
            <tr><td>的中馬券の購入額</td><td className="num">-{yen(t.keibaHitCost)}</td></tr>
            <tr><td>特別控除</td><td className="num">-{yen(TEMPORARY_INCOME_DEDUCTION)}</td></tr>
            <tr><td>一時所得</td><td className="num">{yen(t.temporaryIncome)}</td></tr>
            <tr className="total"><td>課税対象（1/2）</td><td className="num">{yen(t.temporaryTaxable)}</td></tr>
          </tbody>
        </table>
        <p className="muted small">
          参考：年間の購入額合計 {yen(t.keibaPurchase)}。原則として経費にできるのは払戻を受けた馬券の購入額のみです。
          競馬の明細で「的中した馬券の購入額」を入力すると反映されます。
        </p>
      </section>

      <section className="card">
        <h3>計算の前提</h3>
        <div className="form">
          <label className="check">
            <input type="checkbox" checked={s.salaried} onChange={(e) => setTax({ salaried: e.target.checked })} />
            会社員など給与所得者（年末調整あり）
          </label>
          {s.salaried && (
            <>
              <label>
                本業の年収（額面）
                <div className="yen-input"><span>¥</span>
                  <input inputMode="numeric" value={s.salaryAnnual || ''} onChange={(e) => setTax({ salaryAnnual: Number(e.target.value.replace(/,/g, '')) || 0 })} />
                </div>
              </label>
              <label>
                社会保険料の割合（年収に対する概算）
                <div className="yen-input">
                  <input inputMode="decimal" value={Math.round(s.socialInsuranceRate * 1000) / 10} onChange={(e) => setTax({ socialInsuranceRate: (Number(e.target.value) || 0) / 100 })} />
                  <span>%</span>
                </div>
              </label>
            </>
          )}
          {s.salaried && <NetRatioFields />}
          <label>
            その他の所得控除の合計（生命保険料控除・扶養控除など）
            <div className="yen-input"><span>¥</span>
              <input inputMode="numeric" value={s.otherDeductions || ''} onChange={(e) => setTax({ otherDeductions: Number(e.target.value.replace(/,/g, '')) || 0 })} />
            </div>
          </label>
        </div>
        <p className="muted small">
          ※ 本業の所得に副業・競馬の所得を上乗せしたときに増える税額を概算しています。給与所得者は給与以外の所得が年20万円以下なら所得税の確定申告は不要ですが、住民税の申告は必要です。
          住民税の均等割・各種の特例は含みません。正確な税額は税務署・税理士にご確認ください。
        </p>
      </section>
    </div>
  );
}

/** 給与・ボーナスの記録（給与明細の内訳）の年間合計と、計算の前提への反映 */
function PayrollSection({ year }: { year: number }) {
  const { data, updateSettings } = useStore();
  const s = data.settings.tax;
  const p = useMemo(() => estimateTax(data.transactions, year, s).payroll, [data.transactions, year, s]);
  if (p.count === 0) return null;

  return (
    <section className="card">
      <h3>給与・ボーナス（{year}年の記録）</h3>
      <table className="table">
        <tbody>
          <tr><td>額面の合計</td><td className="num">{yen(p.gross)}</td></tr>
          <tr><td>源泉徴収された所得税</td><td className="num">{yen(p.withheld)}</td></tr>
          <tr><td>社会保険料</td><td className="num">{yen(p.socialInsurance)}</td></tr>
          <tr><td>住民税（天引き）</td><td className="num">{yen(p.residentTax)}</td></tr>
        </tbody>
      </table>
      <p className="muted small">
        {p.count}件の記録のうち、額面を入れたものは{p.detailed}件です。
        {p.estimated > 0 && `額面を入れていない${p.estimated}件は、差引支給額（手取り）から額面を見込んで合計しています（下の「手取り÷額面の割合」を使用）。`}
        給与の所得税は会社の年末調整で精算されるため、上の税金の計算には含めていません。
      </p>
      {p.detailed > 0 && (
        <button
          type="button"
          className="btn small"
          onClick={() => {
            if (!confirm(`「本業の年収」を ${yen(p.gross)}、社会保険料の割合を記録から計算した値にします。よろしいですか？（1年分そろってから使うのがおすすめです）`)) return;
            updateSettings({
              tax: { ...s, salaryAnnual: p.gross, socialInsuranceRate: p.gross ? Math.round((p.socialInsurance / p.gross) * 1000) / 1000 : s.socialInsuranceRate },
            });
          }}
        >
          この記録を「計算の前提」の年収・社会保険料に反映
        </button>
      )}
    </section>
  );
}

/** 差引支給額（手取り）から額面を見込む割合 */
function NetRatioFields() {
  const { data, updateSettings } = useStore();
  const s = data.settings.tax;
  const measured = { salary: measuredNetRatio(data.transactions, 'salary'), bonus: measuredNetRatio(data.transactions, 'bonus') };
  const pct = (r: number) => Math.round(r * 1000) / 10;
  const set = (key: 'netRatioSalary' | 'netRatioBonus', v: string) => {
    const n = Number(v) / 100;
    if (n > 0 && n <= 1) updateSettings({ tax: { ...s, [key]: n } });
  };
  return (
    <div className="field">
      <span className="field-label">手取り÷額面の割合（額面を入れていない給与・ボーナスの額面を見込むのに使います）</span>
      {/* 割合が変わったら入力欄を作り直して表示を合わせる */}
      <div className="row" key={`${s.netRatioSalary}-${s.netRatioBonus}`}>
        <label className="grow">給与
          <div className="yen-input"><input inputMode="decimal" defaultValue={pct(s.netRatioSalary)} onBlur={(e) => set('netRatioSalary', e.target.value)} /><span>%</span></div>
        </label>
        <label className="grow">ボーナス
          <div className="yen-input"><input inputMode="decimal" defaultValue={pct(s.netRatioBonus)} onBlur={(e) => set('netRatioBonus', e.target.value)} /><span>%</span></div>
        </label>
      </div>
      <small className="muted">
        例：差引支給額23万円・総支給額29万円なら約79%。
        {(measured.salary || measured.bonus) && (
          <>
            {' '}額面を入れた記録から計算すると、
            {measured.salary && `給与 ${pct(measured.salary)}%`}{measured.salary && measured.bonus && '・'}{measured.bonus && `ボーナス ${pct(measured.bonus)}%`} です。
            <button
              type="button"
              className="link small"
              onClick={() => updateSettings({ tax: { ...s, netRatioSalary: measured.salary ?? s.netRatioSalary, netRatioBonus: measured.bonus ?? s.netRatioBonus } })}
            >
              この割合を使う
            </button>
          </>
        )}
      </small>
    </div>
  );
}
