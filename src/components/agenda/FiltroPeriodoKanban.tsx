import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarIcon, X } from "lucide-react";
import type { DateRange } from "react-day-picker";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button";

interface Props {
  value: DateRange | undefined;
  onChange: (periodo: DateRange | undefined) => void;
}

// Filtro de período do Kanban: sem seleção, o Kanban mostra a janela padrão
// (90 dias para trás e para frente); com período escolhido, busca exatamente
// aquele intervalo — assim dá para ver agendamentos além dessa janela.
export function FiltroPeriodoKanban({ value, onChange }: Props) {
  const label = !value?.from
    ? "Filtrar por data"
    : !value.to || value.from.getTime() === value.to.getTime()
      ? format(value.from, "d 'de' MMM yyyy", { locale: ptBR })
      : `${format(value.from, "d/MM/yy")} a ${format(value.to, "d/MM/yy")}`;

  return (
    <div className="flex items-center gap-1">
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" size="sm" className="h-8 text-xs gap-1.5 font-normal">
            <CalendarIcon className="h-3.5 w-3.5 text-muted-foreground" />
            {label}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto p-0 max-w-[calc(100vw-2rem)] overflow-x-auto">
          <Calendar
            mode="range"
            selected={value}
            onSelect={onChange}
            defaultMonth={value?.from}
            locale={ptBR}
          />
        </PopoverContent>
      </Popover>
      {value?.from && (
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8"
          onClick={() => onChange(undefined)}
          aria-label="Limpar filtro de data"
        >
          <X className="h-3.5 w-3.5" />
        </Button>
      )}
    </div>
  );
}
