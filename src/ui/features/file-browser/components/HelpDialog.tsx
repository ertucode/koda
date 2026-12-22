import { Button } from '@/lib/components/button'
import { Dialog } from '@/lib/components/dialog'
import { cn } from '@/lib/functions/clsx'
import { CheckSquare2Icon, type LucideIcon } from 'lucide-react'
import { dialogActions } from '../dialogStore'

type HelpItem = {
  keys: string[]
  title: string
  description: string
  accent?: 'primary' | 'success' | 'warning'
}

type HelpSection = {
  id: string
  title: string
  description: string
  icon: LucideIcon
  items: HelpItem[]
  note?: string
}

// Add new help topics here. The dialog renders every section using the same layout.
const helpSections: HelpSection[] = [
  {
    id: 'selection',
    title: 'Seçimi değiştirme',
    description:
      'Cursor ve seçim ayrıdır: hareket cursor’ı taşır, seçimi değiştirmez. Shift ile seçerek ilerleyebilir, Ctrl+Space veya ⌘+Click ile öğe ekleyip çıkarabilirsin.',
    icon: CheckSquare2Icon,
    items: [
      {
        keys: ['J / K', '↑ / ↓'],
        title: 'Cursor’ı hareket ettir',
        description: 'Seçimi değiştirmeden aşağı veya yukarı gider. Grid görünümünde bir satır hareket eder.',
      },
      {
        keys: ['H / L', '← / →'],
        title: 'Yatay hareket',
        description: 'Seçimi değiştirmeden grid görünümünde aynı satırda sola veya sağa gider.',
      },
      {
        keys: ['Shift', 'J / K / H / L'],
        title: 'Seçerek hareket et',
        description:
          'Cursor ile yeni öğeye giderken geçtiği öğeleri seçime ekler. Mevcut seçim korunur; böylece parçalı seçim oluşabilir.',
        accent: 'success',
      },
      {
        keys: ['Ctrl', 'J / K / H / L'],
        title: 'Seçimden çıkararak hareket et',
        description:
          'Cursor ile hareket ederken geçtiği öğeleri seçimden çıkarır; diğer seçimleri korur. Ok tuşlarında ⌘ + yön tuşları aynı işi yapar.',
        accent: 'warning',
      },
      {
        keys: ['V'],
        title: 'Yalnızca mevcut öğeyi seç',
        description: 'Diğer seçimleri temizler ve cursor altındaki öğeyi seçer.',
      },
      {
        keys: ['Ctrl', 'Space'],
        title: 'Mevcut öğeyi aç / kapat',
        description: 'Cursor altındaki öğeyi seçime ekler; zaten seçiliyse seçimden çıkarır. Diğer seçimler korunur.',
      },
      {
        keys: ['⌘', 'Click'],
        title: 'Çoklu seçim',
        description: 'Tıklanan öğeyi seçime ekler veya seçimden çıkarır; diğer seçimleri korur.',
        accent: 'success',
      },
      {
        keys: ['Shift', 'Click'],
        title: 'Aralık seç',
        description: 'Başlangıç öğesinden tıklanan öğeye kadar olan aralığı seçer.',
      },
      {
        keys: ['⌘', 'A'],
        title: 'Tümünü seç',
        description: 'Görünür listedeki bütün öğeleri seçer; cursor bulunduğu yerde kalır.',
      },
      {
        keys: ['Esc'],
        title: 'Seçimi temizle',
        description: 'Seçili öğeleri bırakır; cursor yerinde kalır. Boş bir alana tıklamak da seçimi temizler.',
      },
    ],
    note: 'Grid görünümünde J/K bir satır aşağı/yukarı, H/L aynı satırda sola/sağa hareket eder; Shift ve Ctrl varyasyonları da aynı yön kurallarını kullanır. Grid’de Shift+Click veya drag dikdörtgen, liste görünümünde bitişik aralık seçer. Liste görünümünde H/L/←/→ ile yatay hareket yapılmaz. Seçim hareketi listenin sonunda başa sarmaz.',
  },
]

const accentClasses: Record<NonNullable<HelpItem['accent']>, string> = {
  primary: 'border-primary/30 bg-primary/5',
  success: 'border-success/30 bg-success/5',
  warning: 'border-warning/30 bg-warning/5',
}

export function HelpDialog() {
  return (
    <Dialog
      title="Koda Yardım"
      onClose={dialogActions.close}
      className="w-[min(720px,90vw)]"
      footer={
        <Button className="btn-sm btn-ghost" onClick={dialogActions.close}>
          Kapat
        </Button>
      }
    >
      <div className="overflow-y-auto max-h-[60vh] pr-1 space-y-4">
        {helpSections.map(section => (
          <HelpSectionView key={section.id} section={section} />
        ))}
      </div>
    </Dialog>
  )
}

function HelpSectionView({ section }: { section: HelpSection }) {
  const Icon = section.icon

  return (
    <section className="rounded-xl border border-base-300 overflow-hidden">
      <header className="flex items-start gap-3 bg-base-200 p-4">
        <div className="rounded-lg bg-primary/10 text-primary p-2">
          <Icon className="size-5" />
        </div>
        <div>
          <h4 className="font-semibold">{section.title}</h4>
          <p className="text-sm text-base-content/60 mt-0.5">{section.description}</p>
        </div>
      </header>

      <div className="grid gap-2 p-3 sm:grid-cols-2">
        {section.items.map(item => (
          <article
            key={`${section.id}-${item.keys.join('-')}`}
            className={cn(
              'rounded-lg border border-base-300 p-3',
              item.accent && accentClasses[item.accent]
            )}
          >
            <div className="flex flex-wrap gap-1 mb-2" aria-label={item.keys.join(' + ')}>
              {item.keys.map(key => (
                <kbd key={key} className="kbd kbd-sm bg-base-100 shadow-sm">
                  {key}
                </kbd>
              ))}
            </div>
            <h5 className="text-sm font-semibold">{item.title}</h5>
            <p className="text-xs leading-relaxed text-base-content/65 mt-1">{item.description}</p>
          </article>
        ))}
      </div>

      {section.note && (
        <p className="border-t border-base-300 bg-base-200/50 px-4 py-2.5 text-xs text-base-content/60">
          <span className="font-semibold text-base-content/80">Not:</span> {section.note}
        </p>
      )}
    </section>
  )
}
