import { api } from "./client";
import type { StudentNavigationConfig } from "@/lib/studentNavigation";

export const getStudentNavigationConfigApi = () =>
  api.get<StudentNavigationConfig>("/lms/student-navigation").then((response) => response.data);

export const getAdminStudentNavigationConfigApi = () =>
  api.get<StudentNavigationConfig>("/lms/admin/student-navigation").then((response) => response.data);

export const saveStudentNavigationConfigApi = (config: StudentNavigationConfig) =>
  api.put<StudentNavigationConfig>("/lms/admin/student-navigation", config).then((response) => response.data);
