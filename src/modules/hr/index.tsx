import { IconUsers } from '../../core/icons'
import type { AppModule } from '../../core/types'
import ColPage from './ColPage'

const ANY = 'hr.view|hr.edit'

/**
 * MÔ-ĐUN NHÂN SỰ. Bảng: hr_*  ·  Quyền: hr.view, hr.edit (không gán sẵn cho vai trò nào, Chủ luôn có).
 * Hiện có COL (chi phí lương). Sau này thêm Định biên, Chấm công, Tuyển dụng... thành các mục mới trong nhóm "Nhân sự".
 */
export const hrModule: AppModule = {
  id: 'hr',
  title: 'Nhân sự',
  nav: [{ path: '/hr/col', label: 'COL chi phí lương', icon: <IconUsers />, perm: ANY, group: 'Nhân sự' }],
  routes: [
    { path: '/hr/col', element: <ColPage />, perm: ANY },
    { path: '/hr', element: <ColPage />, perm: ANY },
  ],
}
