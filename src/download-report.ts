import { buildAnalysisReportExcelJs, buildAnalysisReportXlsx } from './report-workbook';
import { loadPropertyTaxBaselines } from './property-tax-baselines';
import type { GlobalParameters, House } from './types';

const filenameToken = (value: string) => value
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 48);

/** Builds and downloads the same analysis workbook for either the board or one property. */
export async function downloadAnalysisReport(
  houses: House[],
  globalParams: GlobalParameters,
  singlePropertyName?: string
): Promise<void> {
  if (houses.length === 0) return;

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const [{ utils: XLSXUtils }, ExcelJS, taxBaselines] = await Promise.all([
    import('xlsx'),
    import('exceljs'),
    loadPropertyTaxBaselines()
  ]);
  const model = buildAnalysisReportXlsx(XLSXUtils, houses, globalParams, taxBaselines);
  const workbook = buildAnalysisReportExcelJs(ExcelJS, XLSXUtils, model);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const download = document.createElement('a');
  const propertyToken = singlePropertyName ? filenameToken(singlePropertyName.split(',')[0]) : '';
  download.href = url;
  download.download = `investor-sidecar${propertyToken ? `-${propertyToken}` : ''}-${timestamp}.xlsx`;
  document.body.appendChild(download);
  download.click();
  download.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
