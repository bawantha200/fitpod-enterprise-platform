export const headerNavigationDefinitions = [
  { id: 'home', label: 'Home', href: '/', icon: 'Home', end: true },
  { id: 'bookings', label: 'Bookings', href: '/our-pod', icon: 'CalendarDays' },
  { id: 'about', label: 'About Us', href: '/about', icon: 'Info' },
  { id: 'services', label: 'Services', href: '/services', icon: 'Dumbbell' },
  { id: 'cafe', label: 'Cafe', href: '/cafe', icon: 'Coffee' },
  { id: 'contact', label: 'Contact Us', href: '/contact', icon: 'Mail' },
];

const defaultExploreLinks = [
  { id: 'home', label: 'Home' },
  { id: 'about', label: 'About Us' },
  { id: 'services', label: 'Services' },
  { id: 'ourPod', label: 'Our Pod' },
];

const defaultDiscoverLinks = [
  { id: 'cafe', label: 'Cafe' },
  { id: 'contact', label: 'Contact Us' },
  { id: 'booking', label: 'Book Your Pod' },
  { id: 'login', label: 'Login' },
];

export const footerSections = [
  { id: 'brand', label: 'Brand', description: 'Wordmark and brand description.' },
  { id: 'explore', label: 'Explore Links', description: 'Four fixed links with protected destinations.' },
  { id: 'discover', label: 'Discover Links', description: 'Four fixed links with protected destinations.' },
  { id: 'getInTouch', label: 'Get in Touch', description: 'Contact heading, two-line message, and contact button.' },
  { id: 'bottomRow', label: 'Bottom Row', description: 'Generated copyright year and closing slogan.' },
];

export const headerSections = [
  { id: 'brand', label: 'Brand', description: 'Wordmark and logo reference.' },
  { id: 'navigation', label: 'Navigation', description: 'Six fixed navigation labels and destinations.' },
  { id: 'bookingCta', label: 'Booking CTA', description: 'One label used by the desktop and mobile previews.' },
];

const aboutMissionVisionCards = [
  { id: 'mission', label: 'OUR MISSION', title: 'Make fitness personal.', description: 'To make fitness more comfortable, accessible, and personal by providing private, smart, and fully equipped workout spaces that fit different lifestyles.' },
  { id: 'vision', label: 'OUR VISION', title: 'Wellness that fits your life.', description: 'To redefine the fitness experience in Sri Lanka through convenient private workout spaces and a more thoughtful approach to everyday wellness.' },
];

export const createInitialAboutContent = () => ({
  contentId: 'about',
  sections: {
    hero: {
      eyebrow: 'ABOUT FITPOD', headingLine1: 'MORE SPACE', headingLine2: 'FOR YOU.',
      description: 'Fitness should feel personal. We are creating a more considered way to move in Sri Lanka: a private smart gym pod, reserved for you and the people you choose.',
      ctaLabel: 'Explore Our Pod', image: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=1200&q=85', imageAlt: 'Modern private fitness space',
    },
    concept: {
      eyebrow: 'NOT ANOTHER CROWDED GYM', heading: "Privacy isn't an upgrade. It's the whole idea.",
      description: 'FitPod is a fully equipped workout space you reserve for a fixed session. Train alone or with selected friends, without sharing your pod with strangers. Your time, your people, your privacy.',
      secondaryStatement: 'Less waiting.\nLess noise.\nMore you.',
      supportingDescription: 'Book your preferred session, arrive at your scheduled time, and enjoy your own private workout environment. With smart access and a dedicated space, you can focus on what matters most — your fitness journey.',
      featureLabels: ['Private Space', 'Flexible Sessions'],
    },
    missionVision: {
      eyebrow: 'WHAT MOVES US', heading: 'A better experience,\nfrom the inside out.', cards: aboutMissionVisionCards.map((card) => ({ ...card })),
    },
    cafePromotion: {
      image: 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?w=1200&q=85', imageAlt: 'Fresh healthy food and nutrition',
      eyebrow: 'TRAIN WELL. FEEL WELL.', heading: 'Your workout is just the beginning.',
      description: 'A great fitness journey goes beyond the workout. Complement your training with fresh juices, smoothies, and nutritious options at our natural nutrition cafe. Because feeling good starts from within.',
      ctaLabel: 'Explore Our Cafe',
    },
    closingCta: {
      eyebrow: 'MAKE ROOM FOR YOUR NEXT CHAPTER', headingLine1: 'YOUR SPACE IS', headingLine2: 'WAITING.',
      description: 'Your fitness journey deserves a space of its own. Make your next move with FitPod.', buttonLabel: 'Book Your Pod',
    },
  },
});

const podFeatureCards = [
  { id: 'build', label: '01 / BUILD', title: 'Strength training', description: 'A dedicated strength setup lets you move through your workout with intention.', icon: 'Dumbbell' },
  { id: 'move', label: '02 / MOVE', title: 'Cardio equipment', description: 'Bring energy to your warm-up or make cardio the focus of your session.', icon: 'Activity' },
  { id: 'adapt', label: '03 / ADAPT', title: 'Dumbbells & resistance', description: 'Versatile free weights and resistance equipment for the way you like to train.', icon: 'Zap' },
];

export const createInitialOurPodContent = () => ({
  contentId: 'our-pod',
  sections: {
    hero: {
      eyebrow: 'THE FITPOD EXPERIENCE', headingLine1: 'ONE POD.', headingLine2: 'ALL YOURS.',
      description: 'A complete workout environment with the privacy of your own space. Thoughtfully equipped. Smartly connected.',
      image: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1800&q=85', imageAlt: 'FitPod private gym environment',
    },
    stepInside: {
      eyebrow: 'STEP INSIDE', headingLine1: 'Designed for focus.', headingLine2: 'Equipped for movement.',
      images: [
        { id: 'strength', image: 'https://images.unsplash.com/photo-1581009146145-b5ef050c2e1e?auto=format&fit=crop&w=1000&q=85', imageAlt: 'Strength training equipment', caption: '01 / Strength, within reach.' },
        { id: 'environment', image: 'https://images.unsplash.com/photo-1571902943202-507ec2618e8f?auto=format&fit=crop&w=1000&q=85', imageAlt: 'Modern indoor gym environment', caption: '02 / Your own air-conditioned environment.' },
      ],
    },
    equipmentFeatures: {
      eyebrow: 'THE ESSENTIALS, ELEVATED', headingLine1: 'A complete gym.', headingLine2: 'Without the crowd.',
      cards: podFeatureCards.map((card) => ({ ...card })),
    },
    builtAroundYou: {
      image: 'https://images.unsplash.com/photo-1517836357463-d25dfeac3438?auto=format&fit=crop&w=1200&q=85', imageAlt: 'Personal fitness training',
      eyebrow: 'BUILT AROUND YOU', headingLine1: 'Solo focus.', headingLine2: 'Shared motivation.',
      description: 'Book the pod for yourself or select a group session with friends. Your private, air-conditioned environment is supported by smart digital access, with a cleaning and ventilation buffer between every session.',
      ctaLabel: 'Book Your Pod',
    },
    closingCta: {
      eyebrow: 'MAKE ROOM FOR YOUR NEXT CHAPTER', headingLine1: 'MAKE THIS', headingLine2: 'SPACE YOURS.', buttonLabel: 'Book Your Pod',
    },
  },
});

const serviceRentalCards = [
  { id: 'individual', eyebrow: 'INDIVIDUAL', title: 'Time to focus on you.', description: 'Reserve the pod for a personal workout. Strength, cardio or resistance: follow your own routine in your own space.' },
  { id: 'group', eyebrow: 'GROUP', title: 'Your people. Your energy.', description: 'Choose a group booking and train with selected friends. Share the session without sharing your space with strangers.' },
];

const serviceExperienceCards = [
  { id: 'secureEntry', eyebrow: 'SECURE ENTRY', title: 'Smart Access Experience', description: 'Use secure digital access for your reserved session. Your booking and entry information stay connected.', icon: 'ShieldCheck' },
  { id: 'schedule', eyebrow: 'YOUR SCHEDULE', title: 'Flexible Online Booking', description: 'View available fixed sessions, choose your preferred date and time slot, and review your reservation online.', icon: 'CalendarDays' },
  { id: 'connected', eyebrow: 'STAY CONNECTED', title: 'Digital Customer Experience', description: 'The FitPod mobile app and online customer platform bring your bookings, session information and support together.', icon: 'Smartphone' },
];

const serviceBookingSteps = [
  { id: 'chooseReserve', number: '01', title: 'Choose & reserve', description: 'Select individual or group, then choose an available fixed time slot.' },
  { id: 'reviewSession', number: '02', title: 'Review your session', description: 'Check your date, session duration and booking summary.' },
  { id: 'arriveAccess', number: '03', title: 'Arrive & access', description: 'Follow your smart-entry instructions and enjoy your private pod.' },
];

export const createInitialServicesContent = () => ({
  contentId: 'services',
  sections: {
    hero: {
      eyebrow: 'FITNESS, WITHOUT THE FRICTION', headingLine1: 'YOUR SESSION.', headingLine2: 'YOUR WAY.',
      description: 'Private space, thoughtful technology and flexible online booking. Everything works together so you can focus on your workout.',
      image: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=1600&q=85', imageAlt: 'Modern gym workout space',
    },
    podRental: {
      eyebrow: '01 / PRIVATE GYM POD RENTAL', headingLine1: 'The whole pod.', headingLine2: 'Not just a place in it.',
      descriptionBeforePolicy: 'Reserve a fully equipped, air-conditioned gym pod for a private',
      descriptionAfterPolicy: 'workout. No shared floor with strangers.', cards: serviceRentalCards.map((card) => ({ ...card })),
    },
    connectedExperience: {
      eyebrow: '02 / A CONNECTED EXPERIENCE', headingLine1: 'Smart where it matters.', headingLine2: 'Simple where it should be.',
      cards: serviceExperienceCards.map((card) => ({ ...card })),
    },
    bookingProcess: {
      eyebrow: 'FROM BOOKING TO YOUR FIRST REP', headingLine1: 'A little planning.', headingLine2: 'A lot more possibility.',
      steps: serviceBookingSteps.map((step) => ({ ...step })),
    },
    closingCta: {
      eyebrow: 'MAKE ROOM FOR YOUR NEXT CHAPTER', headingLine1: 'YOUR SPACE IS', headingLine2: 'WAITING.', buttonLabel: 'Book Your Pod',
    },
  },
});

const faqItems = [
  { id: 'whatIsFitPod', question: 'What is FitPod?', answer: 'FitPod is a private smart gym pod rental service with a natural nutrition cafe in Sri Lanka. Reserve a fully equipped workout space for yourself or your selected friends, without sharing with strangers.', categoryId: 'all' },
  { id: 'privatePodBooking', question: 'How does private pod booking work?', answer: 'Simply log in to your FitPod account, select your preferred date and available one-hour session, and complete your booking. Once your booking is confirmed, you will receive the details needed to access your private workout space.', categoryId: 'bookingsAccess' },
  { id: 'bringFriends', question: 'Can I bring my friends?', answer: 'Yes! You can invite your selected friends through the group booking feature. Each participant can confirm their invitation, and their individual share is deducted from their own FitPod wallet once everyone accepts.', categoryId: 'bookingsAccess' },
  { id: 'smartAccess', question: 'How does smart access work?', answer: 'After your booking is successfully confirmed, FitPod provides the access passcode for your reserved session. You can use this passcode to unlock the smart door lock during your booking time.', categoryId: 'bookingsAccess' },
  { id: 'whatToBring', question: 'What should I bring?', answer: 'Bring comfortable workout clothes, suitable footwear, a towel, and a water bottle. The pod is equipped with workout equipment, so you can focus on your session.', categoryId: 'bookingsAccess' },
  { id: 'cancelBooking', question: 'How do I cancel a booking?', answer: 'You can manage your bookings through your FitPod account. Cancellation eligibility and any applicable refund depend on the booking cancellation policy. Please check the booking details before confirming a cancellation.', categoryId: 'bookingsAccess' },
  { id: 'contactSupport', question: 'How can I contact support?', answer: 'You can contact our team through the Contact Us page or use the FitPod Assistant for general questions about bookings, smart access, and the FitPod experience.', categoryId: 'cafeSupport' },
  { id: 'cafeOffer', question: 'What does the cafe offer?', answer: 'The FitPod natural nutrition cafe complements your workout experience with refreshing drinks and nutrition-focused food options. You can enjoy a refreshing break before or after your workout.', categoryId: 'cafeSupport' },
];

export const createInitialFaqContent = () => ({
  contentId: 'faq',
  sections: {
    hero: { eyebrow: 'A LITTLE MORE CLARITY', headingLine1: 'GOOD QUESTIONS.', headingLine2: 'STRAIGHT ANSWERS.', description: 'Everything you need to know about your space, your booking and the FitPod experience.' },
    questions: {
      categories: [
        { id: 'all', label: 'All questions' },
        { id: 'bookingsAccess', label: 'Bookings & access' },
        { id: 'cafeSupport', label: 'Cafe & support' },
      ],
      items: faqItems.map((item) => ({ ...item })),
    },
    contactCta: {
      eyebrow: 'STILL CURIOUS?', heading: 'LET’S TALK.',
      description: 'Ask the FitPod Assistant or send our team a message. We’re here to help with bookings, smart access, the cafe and general support.',
      buttonLabel: 'Contact Us',
    },
  },
});

const contactFaqItems = [
  { id: 'bookWithFriends', question: 'Can I book with friends?', answer: 'Yes. Select a group session and reserve the pod with your chosen friends.' },
  { id: 'sessionLength', question: 'How long is a session?', answer: 'A normal workout session is 60 minutes, with a 15-minute cleaning and ventilation buffer between sessions.' },
];

export const createInitialContactContent = () => ({
  contentId: 'contact',
  sections: {
    hero: { eyebrow: 'LET’S CONNECT', headingLine1: 'WE’RE HERE', headingLine2: 'FOR YOUR NEXT MOVE.', description: 'A question about your booking, the pod or our cafe? Start a conversation with FitPod.' },
    formContent: {
      heading: 'Send us a message',
      fields: [
        { id: 'name', label: 'Name', placeholder: 'Your full name' },
        { id: 'email', label: 'Email', placeholder: 'you@example.com' },
        { id: 'subject', label: 'Subject', placeholder: 'What can we help with?' },
        { id: 'message', label: 'Message', placeholder: 'Tell us a little more...' },
      ],
      submitLabel: 'Send Message',
      privacyNotice: 'Your details are used to respond to your enquiry.',
    },
    contactDetails: {
      heading: 'A real conversation.\nA little more clarity.',
      introduction: 'Contact information will be added before launch.',
      phoneLabel: 'PHONE', phoneValue: '[Phone number]',
      emailLabel: 'EMAIL', emailValue: '[Email address]',
      addressLabel: 'VISIT US', addressLine1: '[Street address]', addressLine2: '[City], Sri Lanka',
    },
    location: { eyebrow: 'FIND YOUR SPACE', heading: 'See you at FitPod.', placeholder: 'Location map will appear here once the address is confirmed.' },
    faq: { items: contactFaqItems.map((item) => ({ ...item })) },
    faqCta: { buttonLabel: 'Explore All FAQs' },
  },
});

export const createInitialCafeContent = () => ({
  contentId: 'cafe',
  sections: {
    hero: {
      eyebrow: 'THE FITPOD NATURAL NUTRITION CAFE', headingLine1: 'GOOD ENERGY.', headingLine2: 'NATURALLY.',
      description: 'Fresh ingredients. Thoughtful choices. A little time to refuel, before or after your workout.',
      image: 'https://images.unsplash.com/photo-1547592180-85f173990554?w=1800', imageAlt: 'Fresh natural drinks',
      overlayEyebrow: 'MOVE. REFUEL. REPEAT.', overlayHeading: 'Your feel-good stop.',
    },
    menuIntroduction: { eyebrow: 'FRESHLY MADE FOR YOU', heading: 'Explore our menu.', description: 'Discover refreshing drinks made to complement your FitPod experience.' },
    cafeExperience: {
      image: 'https://images.unsplash.com/photo-1490645935967-10de6ba17061?w=1200', imageAlt: 'Fresh natural ingredients',
      eyebrow: 'FUEL YOUR FITNESS JOURNEY', headingLine1: 'Feel good,', headingLine2: 'from within.',
      paragraphOne: 'Fitness and nourishment belong together. The FitPod cafe brings fresh juices, smoothies and natural drinks into the same considered experience.',
      paragraphTwo: 'Simple ingredients. A slower moment. Better energy for whatever comes next.',
      ctaLabel: 'Explore Our Drinks ↓',
    },
    closingCta: { eyebrow: 'MOVE. REFUEL. REPEAT.', headingLine1: 'YOUR NEXT', headingLine2: 'FEEL-GOOD MOMENT.', buttonLabel: 'Explore Our Menu' },
  },
});

export const approvedFeatureIcons = {
  ShieldCheck: 'Privacy and protection',
  Smartphone: 'Phone and digital access',
  Dumbbell: 'Fitness equipment',
  Users: 'People and groups',
  CalendarDays: 'Calendar and booking',
  Target: 'Focus and goals',
};

export const homePageSections = [
  { id: 'hero', label: 'Hero', description: 'Opening message, background, and calls to action.' },
  { id: 'about', label: 'About', description: 'The introduction to the FitPod experience.' },
  { id: 'features', label: 'Feature Cards', description: 'Six fixed feature cards in their current order.' },
  { id: 'howItWorks', label: 'How It Works', description: 'Four fixed booking steps in their current order.' },
  { id: 'ourPod', label: 'Our Pod', description: 'Pod marketing copy, equipment list, and image.' },
  { id: 'cafe', label: 'Cafe', description: 'Cafe marketing copy and image.' },
  { id: 'closingCta', label: 'Closing CTA', description: 'Closing message and booking call to action.' },
];

export const isSafeImageReference = (value) => {
  if (typeof value !== 'string' || !value || value.length > 2048 || value.startsWith('//')
    || value.includes('\\') || Array.from(value).some((character) => character.charCodeAt(0) <= 0x20 || character === '\x7f')) return false;
  if (value.startsWith('/')) return true;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
};
const isPlainText = (value) => !/<\/?[a-z][^>]*>/i.test(value) && !Array.from(value).some((character) => {
  const code = character.charCodeAt(0);
  return (code < 32 && ![9, 10, 13].includes(code)) || code === 127;
});
export const MAX_WEBSITE_CONTENT_BYTES = 256 * 1024;

export const isSafeHeaderLogoReference = (value) => typeof value === 'string'
  && Boolean(value.trim())
  && isSafeImageReference(value)
  && !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code <= 0x20 || code === 0x7f || character === '\\';
  })
  && !/%(?![0-9a-f]{2})/i.test(value);

export const validateHomeSection = (sectionId, value) => {
  const errors = {};
  const addTextError = (field, text, { required = true, maxLength = 2000 } = {}) => {
    if (typeof text !== 'string' || (required && !text.trim())) errors[field] = 'This field is required.';
    else if (text.length > maxLength) errors[field] = `Use ${maxLength} characters or fewer.`;
  };
  const addImageError = (field, text) => {
    if (!isSafeImageReference(text)) errors[field] = 'Use an http(s) URL or a root-relative local image path.';
  };

  if (!value || typeof value !== 'object') return { section: 'Section content is missing.' };
  if (['hero', 'ourPod', 'cafe'].includes(sectionId)) {
    const imageField = sectionId === 'hero' ? 'backgroundImage' : 'image';
    addImageError(imageField, value[imageField]);
  }

  Object.entries(value).forEach(([field, fieldValue]) => {
    if (typeof fieldValue === 'string' && field !== 'backgroundImage' && field !== 'image' && field !== 'imageAlt') {
      addTextError(field, fieldValue);
    }
  });
  if (sectionId === 'ourPod' || sectionId === 'cafe') addTextError('imageAlt', value.imageAlt);

  if (sectionId === 'features') {
    if (!Array.isArray(value.cards) || value.cards.length !== 6) errors.cards = 'Keep exactly six feature cards in the existing order.';
    else value.cards.forEach((card, index) => {
      if (!card) {
        errors[`cards.${index}`] = 'Feature card content is missing.';
        return;
      }
      if (card.number !== String(index + 1).padStart(2, '0')) errors[`cards.${index}.number`] = 'Card numbering and order are fixed.';
      ['title', 'description'].forEach((field) => {
        if (typeof card[field] !== 'string' || !card[field].trim()) errors[`cards.${index}.${field}`] = 'This field is required.';
        else if (card[field].length > 500) errors[`cards.${index}.${field}`] = 'Use 500 characters or fewer.';
      });
      if (!Object.hasOwn(approvedFeatureIcons, card.icon)) errors[`cards.${index}.icon`] = 'Select an approved icon.';
    });
  }
  if (sectionId === 'howItWorks') {
    if (!Array.isArray(value.steps) || value.steps.length !== 4) errors.steps = 'Keep exactly four steps in the existing order.';
    else value.steps.forEach((step, index) => {
      if (!step) {
        errors[`steps.${index}`] = 'Step content is missing.';
        return;
      }
      if (step.number !== String(index + 1).padStart(2, '0')) errors[`steps.${index}.number`] = 'Step numbering and order are fixed.';
      ['title', 'description'].forEach((field) => {
        if (typeof step[field] !== 'string' || !step[field].trim()) errors[`steps.${index}.${field}`] = 'This field is required.';
        else if (step[field].length > 500) errors[`steps.${index}.${field}`] = 'Use 500 characters or fewer.';
      });
    });
  }
  if (sectionId === 'ourPod') {
    if (!Array.isArray(value.items) || value.items.length !== 5) errors.items = 'Keep the existing five equipment and facility items.';
    else value.items.forEach((item, index) => {
      if (!item || typeof item.text !== 'string' || !item.text.trim()) errors[`items.${index}.text`] = 'This field is required.';
      else if (item.text.length > 200) errors[`items.${index}.text`] = 'Use 200 characters or fewer.';
    });
  }
  const structureErrors = {};
  const defaults = createInitialHomePageContent().sections[sectionId];
  if (defaults) validateAgainstPageDefaults(structureErrors, value, defaults, sectionId, 'home');
  return {
    ...Object.fromEntries(Object.entries(structureErrors).map(([path, message]) => [
      path.slice(sectionId.length + 1) || 'section', message,
    ])),
    ...errors,
  };
};

export const validateHomePageContent = (content) => {
  if (!hasExactKeys(content, ['pageId', 'sections']) || content.pageId !== 'home'
    || !hasExactKeys(content.sections, homePageSections.map(({ id }) => id))) {
    return { structure: 'Home page identifier or structure is invalid.' };
  }
  const errors = {};
  homePageSections.forEach(({ id }) => {
    const sectionErrors = validateHomeSection(id, content?.sections?.[id]);
    Object.entries(sectionErrors).forEach(([field, message]) => {
      errors[`${id}.${field}`] = message;
    });
  });
  return errors;
};

export const hasExactKeys = (value, keys) => value
  && typeof value === 'object'
  && !Array.isArray(value)
  && Object.keys(value).length === keys.length
  && keys.every((key) => Object.hasOwn(value, key));

const requiredFooterText = (errors, key, value, maxLength) => {
  if (typeof value !== 'string' || !value.trim()) errors[key] = 'This field is required.';
  else if (value.length > maxLength) errors[key] = `Use ${maxLength} characters or fewer.`;
  else if (!isPlainText(value)) errors[key] = 'Use plain text without markup or control characters.';
};

const validateFooterLinkGroup = (errors, groupId, value, defaults) => {
  if (!hasExactKeys(value, ['heading', 'links'])) {
    errors[`${groupId}.structure`] = 'Footer link group structure is invalid.';
    return;
  }
  requiredFooterText(errors, `${groupId}.heading`, value.heading, 80);
  if (!Array.isArray(value.links) || value.links.length !== defaults.length) {
    errors[`${groupId}.links`] = `Keep exactly ${defaults.length} Footer links in their existing order.`;
    return;
  }
  value.links.forEach((link, index) => {
    if (!hasExactKeys(link, ['id', 'label']) || link.id !== defaults[index].id) {
      errors[`${groupId}.links.${index}.id`] = 'Footer link identifiers and order are fixed.';
      return;
    }
    requiredFooterText(errors, `${groupId}.links.${index}.label`, link.label, 80);
  });
};

export const validateFooterContent = (content) => {
  const errors = {};
  const sectionIds = footerSections.map(({ id }) => id);
  if (!hasExactKeys(content, ['contentId', 'sections']) || content.contentId !== 'shared-footer') {
    errors.structure = 'Footer content identifier or structure is invalid.';
    return errors;
  }
  if (!hasExactKeys(content.sections, sectionIds)) {
    errors.sections = 'Footer section identifiers or structure are invalid.';
    return errors;
  }

  const { brand, explore, discover, getInTouch, bottomRow } = content.sections;
  if (!hasExactKeys(brand, ['wordmark', 'description'])) errors['brand.structure'] = 'Brand section structure is invalid.';
  else {
    requiredFooterText(errors, 'brand.wordmark', brand.wordmark, 80);
    requiredFooterText(errors, 'brand.description', brand.description, 500);
  }
  validateFooterLinkGroup(errors, 'explore', explore, defaultExploreLinks);
  validateFooterLinkGroup(errors, 'discover', discover, defaultDiscoverLinks);

  if (!hasExactKeys(getInTouch, ['heading', 'messageLines', 'ctaLabel'])) errors['getInTouch.structure'] = 'Contact section structure is invalid.';
  else {
    requiredFooterText(errors, 'getInTouch.heading', getInTouch.heading, 80);
    if (!Array.isArray(getInTouch.messageLines) || getInTouch.messageLines.length !== 2) {
      errors['getInTouch.messageLines'] = 'The contact message must contain exactly two lines.';
    } else {
      getInTouch.messageLines.forEach((line, index) => requiredFooterText(errors, `getInTouch.messageLines.${index}`, line, 240));
    }
    requiredFooterText(errors, 'getInTouch.ctaLabel', getInTouch.ctaLabel, 80);
  }

  if (!hasExactKeys(bottomRow, ['copyrightWording', 'slogan'])) errors['bottomRow.structure'] = 'Bottom row structure is invalid.';
  else {
    requiredFooterText(errors, 'bottomRow.copyrightWording', bottomRow.copyrightWording, 120);
    requiredFooterText(errors, 'bottomRow.slogan', bottomRow.slogan, 120);
  }
  return errors;
};

export const validateHeaderContent = (content) => {
  const errors = {};
  const sectionIds = headerSections.map(({ id }) => id);
  if (!hasExactKeys(content, ['contentId', 'sections']) || content.contentId !== 'shared-header') {
    errors.structure = 'Header content identifier or structure is invalid.';
    return errors;
  }
  if (!hasExactKeys(content.sections, sectionIds)) {
    errors.sections = 'Header section identifiers or structure are invalid.';
    return errors;
  }

  const { brand, navigation, bookingCta } = content.sections;
  if (!hasExactKeys(brand, ['wordmark', 'logoReference'])) {
    errors['brand.structure'] = 'Brand section structure is invalid.';
  } else {
    requiredFooterText(errors, 'brand.wordmark', brand.wordmark, 60);
    if (!isSafeHeaderLogoReference(brand.logoReference)) {
      errors['brand.logoReference'] = 'Use a valid https, http, or root-relative image reference.';
    }
  }

  if (!hasExactKeys(navigation, ['items'])) {
    errors['navigation.structure'] = 'Navigation section structure is invalid.';
  } else if (!Array.isArray(navigation.items) || navigation.items.length !== headerNavigationDefinitions.length) {
    errors['navigation.items'] = 'Keep exactly six navigation items in their existing order.';
  } else {
    navigation.items.forEach((item, index) => {
      const expected = headerNavigationDefinitions[index];
      if (!hasExactKeys(item, ['id', 'label']) || item.id !== expected.id) {
        errors[`navigation.items.${index}.id`] = 'Navigation identifiers and order are fixed.';
        return;
      }
      requiredFooterText(errors, `navigation.items.${index}.label`, item.label, 60);
    });
  }

  if (!hasExactKeys(bookingCta, ['label'])) {
    errors['bookingCta.structure'] = 'Booking CTA structure is invalid.';
  } else {
    requiredFooterText(errors, 'bookingCta.label', bookingCta.label, 60);
  }
  return errors;
};

export const customerPageFactories = {
  about: createInitialAboutContent,
  'our-pod': createInitialOurPodContent,
  services: createInitialServicesContent,
  cafe: createInitialCafeContent,
  faq: createInitialFaqContent,
  contact: createInitialContactContent,
};

const fixedContactPaths = new Set([
  'formContent.privacyNotice',
  'contactDetails.phoneLabel', 'contactDetails.phoneValue', 'contactDetails.emailLabel', 'contactDetails.emailValue',
  'contactDetails.addressLabel', 'contactDetails.addressLine1', 'contactDetails.addressLine2',
  'location.placeholder',
]);

const validateAgainstPageDefaults = (errors, value, defaults, path, targetId) => {
  if (typeof defaults === 'string') {
    if (fixedContactPaths.has(path) && value !== defaults) {
      errors[path] = 'This unconfirmed or protected content is read-only.';
      return;
    }
    const protectedLeaf = path.split('.').at(-1);
    const editableIcon = targetId === 'home' && /^features\.cards\.\d+\.icon$/.test(path);
    if (['categoryId', 'number', 'icon'].includes(protectedLeaf) && value !== defaults && !editableIcon) {
      errors[path] = 'This classification and display order are application-controlled.';
      return;
    }
    if (typeof value !== 'string' || !value.trim()) {
      errors[path] = 'This field is required.';
      return;
    }
    const image = ['image', 'backgroundImage', 'logoReference'].includes(protectedLeaf);
    const maxLength = image ? 2048 : targetId === 'home' || ['answer', 'description'].includes(protectedLeaf) ? 2000 : 500;
    if (value.length > maxLength) {
      errors[path] = `Use ${maxLength} characters or fewer.`;
      return;
    }
    if (!isPlainText(value)) {
      errors[path] = 'Use plain text without markup or control characters.';
      return;
    }
    if (image && !isSafeImageReference(value)) {
      errors[path] = 'Use an http(s) URL or a root-relative local image path.';
    }
    return;
  }
  if (Array.isArray(defaults)) {
    if (!Array.isArray(value) || value.length !== defaults.length) {
      errors[path] = `Keep exactly ${defaults.length} items in the existing order.`;
      return;
    }
    value.forEach((item, index) => {
      const itemPath = `${path}.${index}`;
      const expected = defaults[index];
      if (expected && typeof expected === 'object' && !Array.isArray(expected)) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors[itemPath] = 'Item structure is invalid.';
          return;
        }
        if (Object.hasOwn(expected, 'id') && item.id !== expected.id) {
          errors[`${itemPath}.id`] = 'Identifiers and item order are fixed.';
          return;
        }
      }
      validateAgainstPageDefaults(errors, item, expected, itemPath, targetId);
    });
    return;
  }
  if (!defaults || typeof defaults !== 'object' || !value || typeof value !== 'object' || Array.isArray(value)) {
    errors[path || 'structure'] = 'Content structure is invalid.';
    return;
  }
  if (!hasExactKeys(value, Object.keys(defaults))) {
    errors[path ? `${path}.structure` : 'structure'] = 'Content structure contains missing or unsupported fields.';
    return;
  }
  Object.keys(defaults).forEach((key) => {
    validateAgainstPageDefaults(errors, value[key], defaults[key], path ? `${path}.${key}` : key, targetId);
  });
};

export const validateCustomerPageContent = (targetId, content) => {
  const factory = customerPageFactories[targetId];
  if (!factory) return { target: 'Unknown customer page content target.' };
  const defaults = factory();
  const errors = {};
  const contentKey = defaults.contentId;
  if (!hasExactKeys(content, ['contentId', 'sections']) || content.contentId !== contentKey) {
    return { structure: 'Content identifier or structure is invalid.' };
  }
  if (targetId === 'faq') {
    const errors = {};
    const questions = content.sections?.questions;
    if (!questions || !Array.isArray(questions.categories) || !Array.isArray(questions.items)) return { 'questions.structure': 'FAQ categories and items are required.' };
    const categoryIds = new Set();
    questions.categories.forEach((category, index) => {
      if (!category || typeof category.id !== 'string' || !category.id.trim() || categoryIds.has(category.id)) errors[`questions.categories.${index}.id`] = 'Category IDs must be unique and non-empty.';
      else categoryIds.add(category.id);
      if (typeof category?.label !== 'string' || !category.label.trim() || category.label.length > 120) errors[`questions.categories.${index}.label`] = 'Enter a category label of 120 characters or fewer.';
    });
    const itemIds = new Set();
    questions.items.forEach((item, index) => {
      if (!item || typeof item.id !== 'string' || !item.id.trim() || itemIds.has(item.id)) errors[`questions.items.${index}.id`] = 'Question IDs must be unique and non-empty.';
      else itemIds.add(item.id);
      if (typeof item?.question !== 'string' || !item.question.trim() || item.question.length > 500) errors[`questions.items.${index}.question`] = 'Enter a question of 500 characters or fewer.';
      if (typeof item?.answer !== 'string' || !item.answer.trim() || item.answer.length > 2000) errors[`questions.items.${index}.answer`] = 'Enter an answer of 2,000 characters or fewer.';
      if (typeof item?.categoryId !== 'string' || !categoryIds.has(item.categoryId)) errors[`questions.items.${index}.categoryId`] = 'Choose an existing category.';
    });
    const otherErrors = {};
    const sections = { ...content.sections, questions: createInitialFaqContent().sections.questions };
    validateAgainstPageDefaults(otherErrors, { ...content.sections, questions: sections.questions }, defaults.sections, '', targetId);
    Object.keys(otherErrors).filter((key) => !key.startsWith('questions.')).forEach((key) => { errors[key] = otherErrors[key]; });
    return errors;
  }
  validateAgainstPageDefaults(errors, content.sections, defaults.sections, '', targetId);
  return errors;
};

export const createInitialFooterContent = () => ({
  contentId: 'shared-footer',
  sections: {
    brand: {
      wordmark: 'fitpod',
      description: 'Your private fitness space. Train your way, at your pace.',
    },
    explore: { heading: 'Explore', links: defaultExploreLinks.map((link) => ({ ...link })) },
    discover: { heading: 'Discover', links: defaultDiscoverLinks.map((link) => ({ ...link })) },
    getInTouch: {
      heading: 'Get in touch',
      messageLines: ['Have questions about FitPod?', "We'd love to hear from you."],
      ctaLabel: 'Contact Us',
    },
    bottomRow: {
      copyrightWording: 'FitPod. All rights reserved.',
      slogan: 'YOUR SPACE. YOUR PACE.',
    },
  },
});

export const createInitialHeaderContent = () => ({
  contentId: 'shared-header',
  sections: {
    brand: { wordmark: 'fitpod', logoReference: '/images/fitpod-logo.jpg' },
    navigation: {
      items: headerNavigationDefinitions.map(({ id, label }) => ({ id, label })),
    },
    bookingCta: { label: 'Book Your Pod' },
  },
});

const defaultFeatureCards = [
  { number: '01', title: 'Complete Privacy', description: 'No strangers. No waiting. Just a private workout space reserved entirely for you.', icon: 'ShieldCheck' },
  { number: '02', title: 'Smart & Secure Access', description: 'Secure digital entry makes accessing your workout session simple and convenient.', icon: 'Smartphone' },
  { number: '03', title: 'Fully Equipped', description: 'Strength, cardio and resistance essentials, ready whenever you are.', icon: 'Dumbbell' },
  { number: '04', title: 'Train Your Way', description: 'Enjoy your workout alone or share your session with friends you choose.', icon: 'Users' },
  { number: '05', title: 'Flexible Booking', description: 'Choose an available session that fits perfectly into your day.', icon: 'CalendarDays' },
  { number: '06', title: 'Stay Focused', description: 'Less noise. More intention. Make every minute of your workout count.', icon: 'Target' },
];

export const createInitialHomePageContent = () => ({
  pageId: 'home',
  sections: {
    hero: {
      eyebrow: 'PRIVATE SMART GYM / SRI LANKA',
      headingLine1: 'YOUR SPACE.',
      headingLine2: 'YOUR PACE.',
      description: 'Experience fitness on your terms. Your private workout space, your equipment, your time.',
      primaryCtaLabel: 'Book Your Pod',
      secondaryCtaLabel: 'Explore FitPod',
      backgroundImage: 'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?auto=format&fit=crop&w=2000&q=85',
      microcopyPrimary: '01 / YOUR POD. NO STRANGERS.',
      microcopySecondary: '60 MINUTES / ENTIRELY YOURS',
      scrollPrompt: 'SCROLL TO EXPLORE',
    },
    about: {
      eyebrow: 'A DIFFERENT WAY TO TRAIN',
      headingLine1: 'Everything you need.',
      headingLine2: 'Nothing in your way.',
      description: 'A private workout experience built around what matters: your comfort, your focus and your time.',
    },
    features: { cards: defaultFeatureCards.map((card) => ({ ...card })) },
    howItWorks: {
      eyebrow: 'SIMPLE BY DESIGN',
      headingLine1: 'Your next workout,',
      headingLine2: 'in four easy steps.',
      steps: [
        { number: '01', title: 'Choose Your Session', description: 'Book a session for yourself or invite your friends.' },
        { number: '02', title: 'Select Your Time', description: 'Choose an available time slot for your workout.' },
        { number: '03', title: 'Confirm Your Booking', description: 'Review your booking details and complete payment.' },
        { number: '04', title: 'Access Your Pod', description: 'Use your smart access details and enjoy your session.' },
      ],
    },
    ourPod: {
      eyebrow: 'MEET YOUR PRIVATE POD',
      headingLine1: 'Small footprint.',
      headingLine2: 'Limitless potential.',
      detailHeadingLine1: 'A complete gym.',
      detailHeadingLine2: 'All to yourself.',
      image: 'https://images.unsplash.com/photo-1534258936925-c58bed479fcb?auto=format&fit=crop&w=1200&q=85',
      imageAlt: 'Private gym pod interior',
      items: [
        { icon: 'Dumbbell', text: 'Strength training equipment' },
        { icon: 'Target', text: 'Cardio equipment' },
        { icon: 'Users', text: 'Dumbbells & resistance equipment' },
        { icon: 'Clock', text: 'Air-conditioned private environment' },
        { icon: 'ShieldCheck', text: 'Smart access system' },
      ],
      ctaLabel: 'Explore Our Pod',
    },
    cafe: {
      eyebrow: 'FITNESS MEETS NUTRITION',
      headingLine1: 'Fuel Your',
      headingLine2: 'Fitness Journey.',
      description: 'Move with intention. Refuel naturally. Discover fresh juices, smoothies and feel-good nutrition at the FitPod Cafe.',
      image: 'https://images.unsplash.com/photo-1505252585461-04db1eb84625?auto=format&fit=crop&w=1200&q=85',
      imageAlt: 'Fresh healthy smoothie and natural nutrition',
      ctaLabel: 'Explore Our Cafe',
    },
    closingCta: {
      eyebrow: 'THE NEXT MOVE IS YOURS',
      headingLine1: 'READY TO MAKE',
      headingLine2: 'FITNESS PERSONAL?',
      buttonLabel: 'Book Your First Session',
    },
  },
});

const sharedTargetValidators = new Map([
  ['home', validateHomePageContent],
  ['shared-footer', validateFooterContent],
  ['shared-header', validateHeaderContent],
  ...Object.keys(customerPageFactories).map((id) => [id, (content) => validateCustomerPageContent(id, content)]),
]);

export function validateContentTarget(targetId, content) {
  const validate = sharedTargetValidators.get(targetId);
  if (!validate) return { target: 'Unknown Page Settings content target.' };
  if (new TextEncoder().encode(JSON.stringify(content)).length > MAX_WEBSITE_CONTENT_BYTES) {
    return { content: 'The content is too large to save. Shorten the draft and try again.' };
  }
  return validate(content);
}
