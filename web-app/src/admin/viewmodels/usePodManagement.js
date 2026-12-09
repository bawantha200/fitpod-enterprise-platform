
import { useState } from 'react';
import { mockPods } from '../models/podModel';

function usePodManagement() {

  // Store pod details
  const [pods, setPods] = useState(mockPods);

  // Store form data
  const [formData, setFormData] = useState({
    ...mockPods[0],
  });

  // Handle input changes
  const handleChange = (e) => {
    const { name, value } = e.target;

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  // Save all pod details
  const savePodDetails = () => {

    setPods((prevPods) =>
      prevPods.map((pod) =>
        pod.id === formData.id
          ? {
              ...pod,
              ...formData,
              capacity: Number(formData.capacity),
              hourlyRate: Number(formData.hourlyRate),
            }
          : pod
      )
    );

    alert('Pod details updated successfully!');
  };

  // Update pricing
  const updatePricing = () => {

    setPods((prevPods) =>
      prevPods.map((pod) =>
        pod.id === formData.id
          ? {
              ...pod,
              hourlyRate: Number(formData.hourlyRate),
            }
          : pod
      )
    );

    alert('Pricing updated successfully!');
  };

  return {
    pods,
    setPods,
    formData,
    setFormData,
    handleChange,
    savePodDetails,
    updatePricing,
  };
}

export default usePodManagement;
