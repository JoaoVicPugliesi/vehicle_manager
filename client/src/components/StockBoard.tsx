import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
  type Modifier,
} from "@dnd-kit/core";
import { GripVertical } from "lucide-react";
import { fullName, type Vehicle } from "../vehicle";
import { VehicleCard } from "./VehicleCard";
import s from "../pages/Dashboard.module.css";

const stockId = "in_stock";
const historyId = "out_of_stock";
const shortcutId = "out_of_stock_shortcut";
const isHistory = (id: unknown) => id === historyId || id === shortcutId;
const dropMessage = "Solte para retirar do estoque";

const boundOverlay: Modifier = ({ transform, draggingNodeRect, windowRect }) => {
  if (!draggingNodeRect || !windowRect) return transform;
  return {
    ...transform,
    x: Math.max(-draggingNodeRect.left, Math.min(
      transform.x, windowRect.width - draggingNodeRect.right,
    )),
  };
};

function DraggableCard({ vehicle }: { vehicle: Vehicle }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } =
    useDraggable({ id: vehicle.id, data: { name: fullName(vehicle) } });
  return (
    <div ref={setNodeRef} className={isDragging ? s.placeholder : undefined}>
      <VehicleCard
        vehicle={vehicle}
        handle={
          <button
            type="button"
            className={s.handle}
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-label={`Arrastar ${fullName(vehicle)}`}
          >
            <GripVertical aria-hidden="true" />
          </button>
        }
      />
    </div>
  );
}

function StockColumn({
  active, rows, selected, mobile, destination,
}: {
  active: boolean;
  rows: Vehicle[];
  selected: boolean;
  mobile: boolean;
  destination: boolean;
}) {
  const { setNodeRef } = useDroppable({
    id: active ? stockId : historyId,
    disabled: mobile && !selected,
  });
  const label = active ? "Em estoque" : "Fora do estoque";
  return (
    <section
      ref={setNodeRef}
      id={active ? "stock" : "history"}
      role={mobile ? "tabpanel" : undefined}
      aria-labelledby={mobile ? (active ? "stock-tab" : "history-tab") : undefined}
      aria-label={label}
      className={[
        s.column, active ? s.active : "", selected ? s.selected : "",
        destination ? s.destination : "",
      ].join(" ")}
    >
      <h2><i />{destination ? dropMessage : label}<small>{rows.length}</small></h2>
      {rows.length ? (
        rows.map((vehicle) => active
          ? <DraggableCard key={vehicle.id} vehicle={vehicle} />
          : <VehicleCard key={vehicle.id} vehicle={vehicle} />)
      ) : (
        <p className="empty">Nenhum veículo {label.toLowerCase()}.</p>
      )}
    </section>
  );
}

function HistoryShortcut({ visible, destination }: {
  visible: boolean;
  destination: boolean;
}) {
  const { setNodeRef } = useDroppable({ id: shortcutId, disabled: !visible });
  return createPortal(
    <div
      ref={setNodeRef}
      hidden={!visible}
      className={s.shortcut + (destination ? " " + s.destination : "")}
    >
      {visible && (
        <>
          <strong>Fora do estoque</strong>
          <span>{destination ? dropMessage : "Arraste até aqui para retirar"}</span>
        </>
      )}
    </div>,
    document.body,
  );
}

export function StockBoard({ stock, past, history, mobile, requestDeparture }: {
  stock: Vehicle[];
  past: Vehicle[];
  history: boolean;
  mobile: boolean;
  requestDeparture: (vehicle: Vehicle) => void;
}) {
  const [dragging, setDragging] = useState<Vehicle>();
  const [destination, setDestination] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  const keyboardTarget = useRef(stockId);
  useEffect(() => {
    if (!dragging) return;
    function preventCardNavigation(event: MouseEvent) {
      const link = event.target instanceof Element && event.target.closest("a");
      if (link && board.current?.contains(link)) event.preventDefault();
    }
    // dnd-kit stops click propagation. The browser's link default still needs cancellation.
    window.addEventListener("click", preventCardNavigation, true);
    return () => window.removeEventListener("click", preventCardNavigation, true);
  }, [dragging]);
  const keyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates, context }) => {
    if (event.code === "ArrowLeft" || event.code === "ArrowUp") {
      keyboardTarget.current = stockId;
    } else if (event.code === "ArrowRight" || event.code === "ArrowDown") {
      keyboardTarget.current = shortcutId;
    } else {
      return;
    }
    event.preventDefault();
    const rect = context.droppableRects.get(keyboardTarget.current);
    const card = context.collisionRect;
    if (!rect || !card || keyboardTarget.current === stockId) {
      const original = context.activeNode?.getBoundingClientRect();
      return original && card ? {
        x: currentCoordinates.x + original.left - card.left,
        y: currentCoordinates.y + original.top - card.top,
      } : currentCoordinates;
    }
    return {
      x: currentCoordinates.x + rect.left - card.left,
      y: currentCoordinates.y + rect.bottom - card.top + 8,
    };
  };
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: keyboardCoordinates,
      scrollBehavior: "auto",
      keyboardCodes: {
        start: ["Space", "Enter"],
        end: ["Space", "Enter"],
        cancel: ["Escape", "Tab"],
      },
    }),
  );
  const collisions: CollisionDetection = (args) => {
    // The shortcut is the visible destination when history is hidden on mobile.
    if (!args.pointerCoordinates) return [{ id: keyboardTarget.current }];
    const hits = pointerWithin(args);
    const shortcut = hits.find(({ id }) => id === shortcutId);
    return shortcut ? [shortcut] : hits;
  };
  function clearDrag() {
    setDragging(undefined);
    setDestination(false);
    keyboardTarget.current = stockId;
  }
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisions}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={({ active }) => setDragging(stock.find((v) => v.id === active.id))}
      onDragOver={({ over }) => setDestination(isHistory(over?.id))}
      onDragCancel={clearDrag}
      onDragEnd={({ active, over }) => {
        const vehicle = stock.find((v) => v.id === active.id);
        clearDrag();
        if (vehicle && isHistory(over?.id)) requestDeparture(vehicle);
      }}
      accessibility={{
        restoreFocus: false,
        screenReaderInstructions: {
          draggable: "Pressione Espaço ou Enter para pegar o veículo. Use a seta para a direita ou para baixo para selecionar Fora do estoque, ou a seta para a esquerda ou para cima para voltar. Confirme o destino com Espaço ou Enter. Pressione Escape para cancelar.",
        },
        announcements: {
          onDragStart: ({ active }) => `${active.data.current?.name} selecionado para arrastar.`,
          onDragOver: ({ over }) => isHistory(over?.id)
            ? dropMessage : "Nenhum destino de retirada selecionado.",
          onDragEnd: ({ over }) => isHistory(over?.id)
            ? "Destino Fora do estoque selecionado. Confirme a retirada na janela." : "Movimentação cancelada.",
          onDragCancel: () => "Movimentação cancelada.",
        },
      }}
    >
      <div className={s.board} ref={board}>
        <StockColumn active rows={stock} selected={!history} mobile={mobile} destination={false} />
        <StockColumn active={false} rows={past} selected={history} mobile={mobile} destination={destination} />
      </div>
      <HistoryShortcut visible={!!dragging} destination={destination} />
      {createPortal(
        <DragOverlay
          className={s.overlay}
          modifiers={[boundOverlay]}
          dropAnimation={null}
          zIndex={19}
        >
          {dragging ? <VehicleCard vehicle={dragging} overlay /> : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}
