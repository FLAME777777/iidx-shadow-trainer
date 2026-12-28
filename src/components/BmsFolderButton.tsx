import { requestLibrary } from '../engine/bms/library';

/** 譜面フォルダを選んで、端末の中で解析する。画面を離れても続く */
export function BmsFolderButton({ label = 'BMS フォルダを解析する' }: { label?: string }) {
  return (
    <label className="btn btn-sm btn-primary">
      {label}
      <input
        type="file"
        hidden
        ref={(el) => el?.setAttribute('webkitdirectory', '')}
        onChange={(e) => {
          requestLibrary('scan', [...(e.target.files ?? [])]);
          e.target.value = '';
        }}
      />
    </label>
  );
}
