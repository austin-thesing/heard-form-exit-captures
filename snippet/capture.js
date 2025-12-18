/**
 * HubSpot Form Abandonment Capture Script
 * 
 * This script captures email addresses entered into HubSpot forms
 * when users abandon the form before submitting.
 * 
 * Usage: Add this script before the closing </body> tag on pages with HubSpot forms.
 * 
 * Configuration:
 * - Set WORKER_URL to your Cloudflare Worker URL
 */

(function() {
  'use strict';

  // ============================================
  // CONFIGURATION
  // ============================================
  // Replace with your Cloudflare Worker URL
  const WORKER_URL = 'https://your-worker-name.your-subdomain.workers.dev';
  
  // Debounce delay for email capture (milliseconds)
  const EMAIL_CAPTURE_DELAY = 1000;
  
  // ============================================
  // STATE MANAGEMENT
  // ============================================
  const state = {
    capturedEmail: null,
    formSubmitted: false,
    formId: null,
    formName: null,
    captureSent: false,
    emailInput: null,
  };

  // ============================================
  // UTILITIES
  // ============================================
  
  /**
   * Debounce function to limit how often a function is called
   */
  function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
      const later = () => {
        clearTimeout(timeout);
        func(...args);
      };
      clearTimeout(timeout);
      timeout = setTimeout(later, wait);
    };
  }

  /**
   * Validates email format
   */
  function isValidEmail(email) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  /**
   * Sends captured email to the Cloudflare Worker
   */
  async function sendAbandonmentData(email) {
    // Don't send if already sent or form was submitted
    if (state.captureSent || state.formSubmitted) {
      return;
    }

    // Don't send if email is invalid
    if (!email || !isValidEmail(email)) {
      return;
    }

    // Don't send if it's the same email we already captured
    if (state.capturedEmail === email) {
      return;
    }

    try {
      const payload = {
        email: email,
        pageUrl: window.location.href,
      };

      if (state.formId) {
        payload.formId = state.formId;
      }

      if (state.formName) {
        payload.formName = state.formName;
      }

      const response = await fetch(WORKER_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        // Use keepalive to ensure request completes even if page unloads
        keepalive: true,
      });

      if (response.ok) {
        state.captureSent = true;
        state.capturedEmail = email;
        console.log('[Form Abandonment] Email captured:', email);
      } else {
        console.error('[Form Abandonment] Failed to capture email:', response.status);
      }
    } catch (error) {
      console.error('[Form Abandonment] Error capturing email:', error);
    }
  }

  // Debounced version of send function
  const debouncedSend = debounce(sendAbandonmentData, EMAIL_CAPTURE_DELAY);

  /**
   * Captures email from input field
   */
  function captureEmail(emailValue) {
    if (emailValue && isValidEmail(emailValue)) {
      debouncedSend(emailValue);
    }
  }

  /**
   * Finds email input field in HubSpot form
   */
  function findEmailInput(formElement) {
    // Try multiple selectors for email fields
    const selectors = [
      'input[type="email"]',
      'input[name*="email" i]',
      'input[id*="email" i]',
      'input[class*="email" i]',
    ];

    for (const selector of selectors) {
      const input = formElement.querySelector(selector);
      if (input) {
        return input;
      }
    }

    return null;
  }

  /**
   * Attaches event listeners to a HubSpot form
   */
  function attachFormListeners(formElement) {
    // Find email input
    const emailInput = findEmailInput(formElement);
    if (!emailInput) {
      console.warn('[Form Abandonment] No email input found in form');
      return;
    }

    // Store reference
    state.emailInput = emailInput;

    // Try to get form ID and name from HubSpot form data
    try {
      const formData = formElement.closest('[data-form-id]');
      if (formData) {
        state.formId = formData.getAttribute('data-form-id');
      }

      const formPortalId = formElement.closest('[data-portal-id]');
      if (formPortalId) {
        // Form name might be in a data attribute or we can try to find it
        const formTitle = formElement.querySelector('h3, .hs-form-title');
        if (formTitle) {
          state.formName = formTitle.textContent.trim();
        }
      }
    } catch (e) {
      // Silently fail if we can't extract form metadata
    }

    // Capture email on blur (when user leaves the field)
    emailInput.addEventListener('blur', function() {
      captureEmail(this.value.trim());
    });

    // Capture email on input change (debounced)
    emailInput.addEventListener('input', function() {
      captureEmail(this.value.trim());
    });

    console.log('[Form Abandonment] Listeners attached to form');
  }

  /**
   * Handles HubSpot form ready event
   */
  function handleHubSpotFormReady(event) {
    if (event.data.type === 'hsFormCallback' && event.data.eventName === 'onFormReady') {
      const formId = event.data.id;
      const formElement = document.querySelector(`[data-form-id="${formId}"]`);
      
      if (formElement) {
        attachFormListeners(formElement);
      }
    }
  }

  /**
   * Handles HubSpot form submission
   */
  function handleHubSpotFormSubmit(event) {
    if (event.data.type === 'hsFormCallback' && event.data.eventName === 'onFormSubmitted') {
      state.formSubmitted = true;
      console.log('[Form Abandonment] Form submitted, skipping capture');
    }
  }

  /**
   * Captures email on page unload if form wasn't submitted
   */
  function handleBeforeUnload() {
    if (!state.formSubmitted && state.emailInput && state.emailInput.value) {
      const email = state.emailInput.value.trim();
      if (isValidEmail(email)) {
        // Use sendBeacon for more reliable delivery on page unload
        const payload = JSON.stringify({
          email: email,
          pageUrl: window.location.href,
          formId: state.formId,
          formName: state.formName,
        });

        navigator.sendBeacon(WORKER_URL, payload);
      }
    }
  }

  /**
   * Scans for HubSpot forms on page load
   */
  function scanForForms() {
    // Look for HubSpot form containers
    const formContainers = document.querySelectorAll('[data-form-id], .hs-form');
    
    formContainers.forEach(function(container) {
      const formElement = container.querySelector('form');
      if (formElement && !formElement.dataset.abandonmentCaptured) {
        formElement.dataset.abandonmentCaptured = 'true';
        attachFormListeners(formElement);
      }
    });
  }

  /**
   * Initialize the capture script
   */
  function init() {
    // Listen for HubSpot form events
    window.addEventListener('message', handleHubSpotFormReady);
    window.addEventListener('message', handleHubSpotFormSubmit);

    // Scan for forms on page load
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', scanForForms);
    } else {
      scanForForms();
    }

    // Also scan after a delay (in case forms load dynamically)
    setTimeout(scanForForms, 2000);

    // Capture on page unload
    window.addEventListener('beforeunload', handleBeforeUnload);

    // Use MutationObserver to catch dynamically loaded forms
    const observer = new MutationObserver(function(mutations) {
      scanForForms();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    console.log('[Form Abandonment] Initialized');
  }

  // Initialize when script loads
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

