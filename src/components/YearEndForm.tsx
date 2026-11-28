import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { today } from '../lib/date';
import { yen } from '../lib/format';
import { BASIC_DEDUCTION_ROWS_2026, basicDeductionForm, projectSalaryRevenue } from '../lib/yearEndForm';

const man = (n: number) => `${(n / 10_000).toLocaleString()}万円`;
const reiwa = (year: number) => `令和${year - 2018}年分`;

/** 年末調整の「給与所得者の基礎控除申告書」に書く数字 */
export function YearEndFormSection({ year }: { year: number }) {
  const { data } = useStore();
  const s = data.settings.tax;
  const projection = useMemo(() => projectSalaryRevenue(data.transactions, year, s, today()), [data.transactions, year, s]);
  const [salary, setSalary] = useState(String(projection.amount));
  useEffect(() => setSalary(String(projection.amount)), [projection.amount]);
  const salaryRevenue = Math.max(0, Number(salary.replace(/[,，]/g, '')) || 0);
  const f = useMemo(() => basicDeductionForm(data.transactions, year, s, salaryRevenue), [data.transactions, year, s, salaryRevenue]);

  if (!s.salaried) return null;
  const supported = year >= 2026 && year <= 2027;

  return (
    <section className="card year-end" id="year-end">
      <h3>📝 年末調整の書類に書く数字</h3>
      <p className="muted small">{reiwa(year)} 給与所得者の基礎控除申告書（「あなたの本年中の合計所得金額の見積額の計算」と「控除額の計算」の欄）</p>

      <label className="form">
        <span className="field-label">給与・ボーナスの収入金額（{year}年1年分の額面の見込み）</span>
        <div className="yen-input"><span>¥</span><input inputMode="numeric" value={salary} onChange={(e) => setSalary(e.target.value)} /></div>
        <small className="muted">
          {projection.fromRecords
            ? `記録した${projection.months}か月分の給与とボーナスの額面 ${yen(projection.recorded)}（額面を入れていないものは差引支給額から見込んだ額）に、残りの月を平均月給で見込んで足しています。冬のボーナスなど、これから入る分があれば足してください。`
            : '給与の記録が無いため「計算の前提」の年収を入れています。源泉徴収票や給与明細をもとに直してください。'}
        </small>
      </label>

      <table className="table form-table">
        <thead>
          <tr><th>所得の種類</th><th>収入金額</th><th>所得金額</th></tr>
        </thead>
        <tbody>
          <tr>
            <td>(1) 給与所得</td>
            <td className="num">{f.salaryRevenue.toLocaleString()}円</td>
            <td className="num"><strong>{f.salaryIncome.toLocaleString()}円</strong></td>
          </tr>
          <tr>
            <td>(2) 給与所得以外の所得の合計額</td>
            <td className="num slash">／</td>
            <td className="num"><strong>{f.otherIncome.toLocaleString()}円</strong></td>
          </tr>
          <tr className="total">
            <td colSpan={2}>あなたの本年中の合計所得金額の見積額（(1)と(2)の合計額）</td>
            <td className="num"><strong>{f.totalIncome.toLocaleString()}円</strong></td>
          </tr>
        </tbody>
      </table>
      <p className="muted small">
        (2) の内訳：副業（雑所得）{yen(f.sideIncome)}、競馬（一時所得の1/2）{yen(f.temporaryHalf)}。
        副業の所得が20万円以下で確定申告をしない場合も、この欄には書きます。
      </p>

      {supported ? (
        <>
          <h4>控除額の計算</h4>
          <ul className="deduction-rows">
            {BASIC_DEDUCTION_ROWS_2026.map((r) => {
              const on = f.row?.label === r.label;
              return (
                <li key={r.label} className={on ? 'on' : ''}>
                  <span className="box">{on ? '☑' : '☐'}</span>
                  <span className="grow">{r.label}</span>
                  <span>{r.kubun ? `(${r.kubun})` : ''}</span>
                  <span className="num">{man(r.deduction)}</span>
                </li>
              );
            })}
          </ul>
          <div className="stats">
            <div className="stat"><span className="stat-label">区分Ⅰ（左のA〜Cを記載）</span><strong>{f.kubun ?? '記載なし'}</strong></div>
            <div className="stat"><span className="stat-label">基礎控除の額</span><strong>{f.basicDeduction.toLocaleString()}円</strong></div>
          </div>
          {f.kubun === null && <p className="muted small">合計所得金額が1,000万円を超えるため、配偶者控除・配偶者特別控除は受けられません。</p>}
        </>
      ) : (
        <p className="muted small">基礎控除の額：{f.basicDeduction.toLocaleString()}円（この年分の書類の表は表示していません）</p>
      )}
      <p className="muted small">
        ※ 家計簿の記録から計算した見積額です。給与の額は源泉徴収票・給与明細で確認してください。
        給与収入が850万円を超え、子どもや障害のある家族がいる場合などは「所得金額調整控除」の後の金額を書きます。
      </p>
    </section>
  );
}
