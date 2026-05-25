def price(line, params):
    # Extract input parameters
    weight_kg = line.get("weight_kg", 0)
    country = line.get("country", "")
    service = line.get("service", "Standard")
    cp = line.get("cp", "")
    value = line.get("value", 0)
    payment_type = line.get("payment_type", "prepaid")
    
    breakdown = []
    warnings = []
    
    # Get courier rates from params
    courier_rates = params.get("courier_rates", {})
    
    # Find base rate based on weight
    base_rate = 0
    base_code = "AT0101"
    
    # Look up rate in courier table based on weight brackets
    for weight_bracket, rate in courier_rates.items():
        if weight_kg <= float(weight_bracket.replace("kg", "")):
            base_rate = rate
            break
    
    if base_rate == 0:
        # If weight exceeds maximum bracket, use highest bracket rate
        max_weight = max([float(k.replace("kg", "")) for k in courier_rates.keys()])
        if weight_kg > max_weight:
            base_rate = courier_rates[f"{max_weight}kg"]
            warnings.append(f"Weight {weight_kg}kg exceeds maximum bracket {max_weight}kg")
    
    breakdown.append({
        "code": base_code,
        "concept": "Base transport rate",
        "amount": base_rate
    })
    
    total = base_rate
    
    # Apply fuel surcharge if configured
    fuel_percentage = params.get("fuel_surcharge_percentage", 0)
    if fuel_percentage > 0:
        fuel_amount = base_rate * (fuel_percentage / 100)
        breakdown.append({
            "code": "AT0301",
            "concept": f"Fuel surcharge ({fuel_percentage}%)",
            "amount": fuel_amount
        })
        total += fuel_amount
    
    # Apply COD charges if applicable
    if payment_type in ["cod_cash", "cod_card"]:
        cod_rates = params.get("cod_rates", {})
        cod_rate = cod_rates.get(payment_type, 0)
        if cod_rate > 0:
            cod_code = "AT0201" if payment_type == "cod_cash" else "AT0202"
            breakdown.append({
                "code": cod_code,
                "concept": f"COD fee ({payment_type})",
                "amount": cod_rate
            })
            total += cod_rate
    
    # Check for remote area surcharge based on postal code patterns
    remote_area_patterns = params.get("remote_area_patterns", [])
    remote_surcharge = params.get("remote_area_surcharge", 0)
    
    if cp and remote_area_patterns and remote_surcharge > 0:
        import re
        for pattern in remote_area_patterns:
            if re.match(pattern, cp):
                breakdown.append({
                    "code": "AT1101",
                    "concept": "Remote area surcharge",
                    "amount": remote_surcharge
                })
                total += remote_surcharge
                break
    
    # Contract specifies prices without VAT
    breakdown.append({
        "code": "AT1001",
        "concept": "Prices without VAT/IVA",
        "amount": 0
    })
    
    return {
        "total": round(total, 2),
        "currency": "EUR",
        "breakdown": breakdown,
        "warnings": warnings
    }