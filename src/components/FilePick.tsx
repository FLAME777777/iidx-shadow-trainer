interface FilePickProps {
  label: string;
  onPick: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
  /** ファイルではなく、フォルダを丸ごと選ぶ */
  folder?: boolean;
  disabled?: boolean;
  /** ボタンの見た目 */
  look?: string;
  /** Tab でも選べるように、入力欄をボタンに重ねる */
  focusable?: boolean;
}

/** ファイルやフォルダを選ぶボタン。端末のファイルを読む所は、すべてここを通す */
export function FilePick({ label, onPick, accept, multiple, folder, disabled, look = 'btn-sm', focusable }: FilePickProps) {
  return (
    <label className={`btn ${look}${focusable ? ' file-btn' : ''}`} aria-disabled={disabled}>
      {label}
      <input
        type="file"
        accept={accept}
        multiple={multiple}
        disabled={disabled}
        hidden={!focusable}
        ref={folder ? (el) => el?.setAttribute('webkitdirectory', '') : undefined}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          // 同じファイルを、続けてもう一度選べるようにする
          e.target.value = '';
          if (files.length > 0) onPick(files);
        }}
      />
    </label>
  );
}
