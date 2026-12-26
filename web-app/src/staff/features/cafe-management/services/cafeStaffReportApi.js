import { staffRequest } from '../../../auth/staffApi.js';
import { getCafeReportResponseError } from '../models/cafeStaffReport.js';

export function createCafeStaffReportApi(request = staffRequest) {
  return {
    getReport({ from, to, timeZone, orderType = 'all' }, signal) {
      const params = new URLSearchParams({ from, to, timeZone });
      if (orderType !== 'all') params.set('orderType', orderType);
      return request(`/cafe/reports?${params}`, { signal }).then((report) => {
        const validationError = getCafeReportResponseError(report);
        if (validationError) throw new Error(validationError);
        return report;
      });
    },
  };
}

const cafeStaffReportApi = createCafeStaffReportApi();
export default cafeStaffReportApi;
