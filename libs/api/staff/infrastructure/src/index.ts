export { ORGANIZATION_CATALOG, PLANNING_REFERENCE_SOURCE } from './lib/injection-tokens';
export { StaffModule, type StaffModuleOptions } from './lib/staff.module';
// Dépôts, pour assembler une unité de travail hors de Nest (ADR-0038).
export { PrismaContractRepository } from './lib/persistence/prisma-contract.repository';
export { PrismaEmployeeRepository } from './lib/persistence/prisma-employee.repository';
export { PrismaAbsenceRepository } from './lib/persistence/prisma-absence.repository';
export { PrismaAbsenceWeekReferenceRepository } from './lib/persistence/prisma-absence-week-reference.repository';
export { PrismaWeekAbsencesSnapshotReader } from './lib/persistence/prisma-week-absences-snapshot.reader';
export { PrismaStaffDataEraser } from './lib/persistence/prisma-staff-data-eraser';
