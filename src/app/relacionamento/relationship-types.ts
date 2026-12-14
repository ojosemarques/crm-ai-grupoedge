import type { createRelationshipService } from "@/modules/relationship/application/relationship-service";

type Service = ReturnType<typeof createRelationshipService>;
export type RelationshipScreen = Awaited<ReturnType<Service["screen"]>>;
export type Client = RelationshipScreen["clients"][number];
export type Item = RelationshipScreen["items"][number];
export type Template = RelationshipScreen["templates"][number];
export type Report = RelationshipScreen["reports"][number];
export type Member = RelationshipScreen["members"][number];
export type Detail = NonNullable<RelationshipScreen["detail"]>;
export type Update = Detail["updates"][number];
export type View = "quadro" | "kanban" | "calendario" | "semana" | "painel" | "relatorios" | "configuracoes";
