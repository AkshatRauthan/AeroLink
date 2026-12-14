import { BulkInsertPanel } from '@/components/BulkInsertPanel';

export default function BulkImportPage() {
  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Bulk import &amp; upsert</h1>
          <p className="page-sub">
            Upload or paste JSON arrays to bulk upsert cities, airports, airlines, fleet models,
            airplanes, or periodic schedules.
          </p>
        </div>
      </div>

      <BulkInsertPanel defaultEntity="cities" />
    </div>
  );
}
