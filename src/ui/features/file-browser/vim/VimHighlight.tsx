import { TABLE_HEADER_HEIGHT, TABLE_NAME_START, TABLE_ROW_HEIGHT } from '../config/tableLayout'

export function VimHighlight({
  line,
  until,
  highlighted,
  colorClass,
  ...props
}: { line: number; until: string; highlighted: string; colorClass: string } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className="absolute z-10 whitespace-pre flex items-center select-none"
      style={{
        top: TABLE_HEADER_HEIGHT + line * TABLE_ROW_HEIGHT,
        left: TABLE_NAME_START,
        height: TABLE_ROW_HEIGHT,
        fontSize: fontsize,
      }}
      {...props}
    >
      <span className="opacity-0 h-full flex items-center">{until}</span>
      <span className={colorClass + ' h-full flex items-center'}>{highlighted}</span>
    </div>
  )
}

const fontsize = `0.6875rem`
