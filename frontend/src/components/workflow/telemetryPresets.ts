export const SAMPLE_CLINICAL_NOTE = `ICU-NORTH: 4 units of Norepinephrine left, burning 2.5 units/day, expiring in 45d
DEPOT-CENTRAL: 130 units of Norepinephrine in stock, burning 2.0 units/day, expiring in 16d
CLINIC-EAST: 22 units of Norepinephrine left, burning 1.5 units/day, expiring in 75d
FAC-A: 6 vials of Insulin Glargine left, burning 2.2 units/day, expiring in 32d (cold chain)
DEPOT-CENTRAL: 110 vials of Insulin Glargine in stock, burning 1.6 units/day, expiring in 19d (cold chain)`;

export const SAMPLE_DISPATCH_ALERT = `PED-WEST: 5 units of Ceftriaxone IV left, burning 2.8/day, expiring in 50d
SOUTH-DEPOT: 165 units of Ceftriaxone IV in stock, burning 2.1/day, expiring in 17d
METRO-ER: 14 units of Ceftriaxone IV left, burning 3.0/day, expiring in 65d`;

export const SAMPLE_HOSPITAL_CSV = `facility_code,facility_name,medicine_name,current_stock,daily_consumption,expiry_days,lead_time_days,unit_cost,cold_chain
ICU-CENTRAL,Central Trauma ICU,Insulin Glargine 100U,8,2.5,35,5,42,true
DEPOT-NORTH,North Regional Pharmacy,Insulin Glargine 100U,130,2.2,16,5,42,true
CLINIC-EAST,East Maternal Clinic,Insulin Glargine 100U,28,1.5,85,5,42,true
PED-WEST,West Pediatric Ward,Oxytocin 10 IU/mL,7,2.4,40,4,14,true
DEPOT-NORTH,North Regional Pharmacy,Oxytocin 10 IU/mL,115,1.8,18,4,14,true
ICU-CENTRAL,Central Trauma ICU,Vancomycin 500mg IV,95,2.0,22,6,29,false
CLINIC-EAST,East Maternal Clinic,Vancomycin 500mg IV,10,2.6,65,6,29,false`;

export const OUTBREAK_SURGE_CSV = `facility_code,facility_name,medicine_name,current_stock,daily_consumption,expiry_days,lead_time_days,unit_cost,cold_chain
METRO-ER,Metro Emergency Hub,Ceftriaxone 1g IV,12,4.5,45,3,18.5,false
SOUTH-DEPOT,South Logistics Hub,Ceftriaxone 1g IV,210,3.0,19,3,18.5,false
VALLEY-CLINIC,Valley Urgent Care,Ceftriaxone 1g IV,16,3.2,70,3,18.5,false
METRO-ER,Metro Emergency Hub,Salbutamol Inhaler,14,4.0,90,3,11,false
VALLEY-CLINIC,Valley Urgent Care,Salbutamol Inhaler,165,2.1,24,3,11,false`;
